# WO-ITEM-03-015 技术任务书

> 这是本 Work Order 的唯一设计入口。逐任务审计已经完成，但 normal Operation、network Host、reasoning-disable capability与durable diagnostic projection均没有形成accepted source fixed point；第4～8节是待上收设计，不授权实现者自行补齐上游。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-015` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / diagnostic schema `1` / Operation schema `1` |

## 0. 当前裁决与 exact blockers

**不可开始开发。** Nexus证明了“exact Model + 固定最小prompt + durable redacted history”有真实产品价值，Elsewhere证明reasoning模型的连接测试必须显式关闭thinking；但Prologue不能照搬Adeptify自有`testing/terminal/interrupted` lifecycle，因为ITEM-04已经是Operation/Attempt唯一owner。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-015-01` | `OperationKind`没有`model_diagnostic`；WO-ITEM-04-004仍`incomplete`，`prepare`没有`new|join_running|replay_terminal`、prepared validation failure、domain projection、typed recovery或restart execution seam | ITEM-04 / WO-ITEM-04-004、CTR-ITEM-04-002/007 | 接受第4.3节diagnostic Operation projection；Operation/Attempt仍唯一状态owner，domain projection与terminal/reconcile必须同一CAS可见 |
| `BLOCK-03-015-02` | `ModelDiagnosticReceipt`要在failed/cancelled/reconciliation Operation中仍可`get/list`，但当前`TerminalResult<T>`只在completed带T，Attempt/Operation snapshot也不保存typed diagnostic projection | ITEM-04 / CTR-ITEM-04-002 | 加入bounded schema-registered safe projection，允许terminal和reconciliation snapshot/query读取；不得新建ITEM-03 operation ledger |
| `BLOCK-03-015-03` | ACT-010仍`incomplete`，没有可复用的fixed-profile execution driver、metadata-only event sink或long-operation runner；直接调用public `modelCalls.start`无法传internal reasoning disposition并会持久化普通text deltas | ITEM-03 / WO-ITEM-03-010 | 接受第4.4节窄`ModelDiagnosticExecutionDriverV1`，复用同一resolution/fence/parser/terminal owner但固定prompt/options/event profile；无第二ModelCall state machine |
| `BLOCK-03-015-04` | ACT-012与WO-ITEM-12-005/006均`incomplete`；当前一阶段network Port、Host manifest/ACL、native at-most-once ledger和network lease/assert不足以证明真实probe的known-not-dispatched/dispatched/unknown | ITEM-03 WO-012 + ITEM-12 ACT-005/006 + ITEM-02 Host owner | WO012十二项blocker及ITEM12 network enforcement全部accepted；diagnostic只消费同一two-stage dispatch，不新增Rust executor/route/policy |
| `BLOCK-03-015-05` | current Provider/Model contract没有`reasoningDisposition`；OpenAI-compatible `1.0.0`明确不支持thinking control，OpenAI/Anthropic也未声明“omission means disabled” | ITEM-03 Provider adapters / CTR-ITEM-03-001、013～015 | 新semantic adapter version声明并实现第4.2节`minimal_connectivity_v1` capability，或保持unsupported；不能按provider/model/endpoint品牌猜字段 |
| `BLOCK-03-015-06` | ACT-014仍`incomplete`；没有accepted configuration-readiness source，disabled/stale/Credential/attachment失败无法在零network下形成一致denied projection | ITEM-03 / WO-ITEM-03-014 | BLOCK-03-014-01～09关闭；diagnostic消费closed availability/readiness outcome，不用history或last-known-ready授权 |
| `BLOCK-03-015-07` | Plan列`model-diagnostic-repository.ts`会形成第二diagnostic lifecycle/cursor/write owner，且没有production adapter文件；五文件scope无法交付durable history | ITEM-03 Plan + ITEM-04 projection owner | 用第2.2/4.3节ITEM-04 typed projection替换repository文件，allowlist增加pure `domain/model-diagnostic.ts`；ITEM-03不直读Store/建第二cursor |
| `BLOCK-03-015-08` | current input/receipt是open flat shape：无schema/digest/model fingerprint/Clock、`providerCode:string`开放、optional字段组合非法，`signal`/deadline/hash语义未冻结 | ITEM-03 / CTR-ITEM-03-010 | 接受第4.1/4.5节closed tagged schema、bounds、canonical preimage及safe code union；ACT-020 export byte-equivalent |
| `BLOCK-03-015-09` | error codes同时被当start error、diagnostic outcome和history status；cancel/timeout/deny对应Operation terminal state、receipt visibility与retry policy没有唯一表 | ITEM-03 CTR-010 + ITEM-04 CTR-002 | 接受第5.3节outcome/Operation/error三联表；typed receipt可读不等于旧Operation可自动重发 |
| `BLOCK-03-015-10` | raw idempotency key如何派生Operation/diagnostic identity、same-key join/replay、different-input conflict及response-loss恢复没有accepted source | ITEM-04 operation identity + ITEM-03 diagnostic projection | 接受第4.5节owner-bound opaque IDs/request digest；raw key不持久化/公开，Operation ledger仍是唯一idempotency truth |
| `BLOCK-03-015-11` | `AbortSignal`不能跨restart/Tauri，timeout只有wall `timeoutMs`；background runner、Host monotonic deadline、cancel-vs-terminal和late-frame唯一裁决者未冻结 | ITEM-02 Clock + ITEM-03 ACT-010/012 + ITEM-04 terminal CAS | 接受第5.4/6.2节：Host执行fixed total deadline/abort，Operation CAS裁决terminal；restart只投影interrupted，不恢复旧signal |
| `BLOCK-03-015-12` | diagnostic是真实可能计费的Provider request，但Plan未依赖ACT-013 usage或ACT-017 budget；隐藏usage或绕过active budget会制造第二计费语义 | ITEM-03 usage/budget owner + Product Contract | 最小接受“按normal call记录usage并在active budget前置评估”；无法证明usage保持unknown，reasoning tokens必须0，否则Contract violation |
| `BLOCK-03-015-13` | FX-011没有closed schema/count；无ACT-015 direct Node/Vitest/ES2024/static gate；Rust路径当前不存在且Plan Cargo package名与WO012 source不一致 | ITEM-03 Plan + accepted Host workspace | 接受第7节exact 48-case fixture、五文件allowlist与五个direct argv；Rust source/package存在且真实名accepted后才运行 |

解锁顺序：先关闭ITEM-04/10/12/Provider source（`01～05/11`），再关闭availability/usage projection（`06/12`），最后上收ITEM-03本地schema/identity/fixture（`07～10/13`）。十三项全部accepted才可`设计状态=ready`；执行还必须等待ACT-010/012/013/014/017、ITEM-04/12及相应Host实现真实accepted。

## 1. 功能与目标

本任务提供P1显式Model connectivity diagnostic。它对一个exact Model revision发起一次SDK-owned、固定、极小、真实的Model请求，并把结果作为普通Operation的typed safe projection保存和查询。

用户结果：

- 只有用户/App显式调用才产生请求；availability refresh、get/list和startup recovery绝不联网。
- request固定为`minimal_connectivity_v1`，输出预算exact 1 token，reasoning显式disabled，Tool/structured/failover/retry均关闭。
- exact Model、Credential、adapter、Policy、Host network和budget任一失败均在Provider前deny并形成safe history；不按latest/name/endpoint猜替代。
- reachable只在fixed probe得到严格合法、非空、非reasoning的bounded text并有definite Provider terminal后成立。
- crash/IPC response loss无法证明副作用时，Operation进入reconciliation，history为interrupted/unknown；same key只恢复原Operation，不自动发送第二次。
- receipt/history不含prompt、response、reasoning、endpoint、credential、raw provider body/stack或产品UI状态。

非目标：

- 不评测质量、速度排名、benchmark、AB实验、模型推荐、自动fallback或`/models` discovery。
- 不接受public prompt/system/reasoning/options/endpoint/header/private-network/Policy override。
- 不实现Provider/network parser、Credential authorize、Policy evaluator、Operation/Event/Usage repository或Host Rust executor。
- 不创建diagnostic独立lifecycle、Store、cursor、worker、timer、JS mutex或idempotency Map。
- 不进入P0 facade/M2 gate；P1 public export由ACT-020拥有，UI/dialog/copy由App拥有。

需求：`R-05`、`M-01～M-06`、`S-04/05`、`REL-02/05/06`、`SEC-01/04/14`、`ADM-07`。行为：`BEH-ITEM-03-005/007/011/016`。

## 2. 必要背景与系统边界

### 2.1 参考行为的reshape裁决

- Adeptify Nexus `NX-MDL-003`保留exact Model、fixed minimal probe、same-key join、bounded safe history、restart interrupted/no replay。
- Adeptify原`ModelDiagnosticStore testing|terminal|interrupted`不得vendor：Prologue由ITEM-04 Operation/Attempt唯一拥有生命周期。
- Elsewhere当前`Reply with OK + bounded output + reasoningDisposition=disabled`只证明产品痛点；其16-token/options/provider-special-case不成为Prologue Contract。Prologue固定1 token，任何adapter未证明disable capability均零dispatch。
- Settings/Nexus/ITEM-24只消费public handle/receipt/history，不拥有store、abort Map、verified-model flag或availability truth。

### 2.2 accepted source与文件职责

| source | 本任务只消费 |
|---|---|
| WO-ITEM-03-010 | fixed-profile execution consumer seam、single terminal、metadata-only diagnostic event profile |
| WO-ITEM-03-012 | exact two-stage network dispatch、Host deadline/cancel/inspect、three-outcome truth |
| WO-ITEM-03-013/017 | immutable usage append与active budget decision，不复制ledger/aggregate |
| WO-ITEM-03-014 | current configuration-readiness；不把历史diagnostic反馈回ready |
| ITEM-04 CTR-002/003/007 | Operation/Attempt lifecycle、safe typed projection、recovery/query/cursor唯一owner |
| ITEM-12 CTR-005 | Policy+sandbox lease/assert；diagnostic不能扩大network target |
| ITEM-02 CTR-002/009 | exact ref/SHA/Clock；Clock/Host identity由Runtime注入 |

目标文件scope：

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `domain/model-diagnostic.ts` | closed intent/profile/receipt/error、pure validators/mapping/preimages | I/O、Clock、Operation/Provider、Store、AbortController |
| `application/model-diagnostics.ts` | fixed control order、Operation driver、readiness/budget/dispatch、safe projection | direct Store/repository/network/Provider callback、second terminal owner |
| `model-diagnostic-v1.json` | hand-authored literal source/schedule/result/call-count oracle | real key/network/body/path、production helper expected |
| `model-diagnostics.test.ts` | focused contract/behavior/mutation-kill/static parity | 第二Operation/Host/Policy/usage owner、real network claim |
| `item_03_model_diagnostic.rs` | accepted Host seam的fake resolver/socket/clock/ledger schedule | product Rust、external network/real key、manifest/ACL变更 |

Plan当前`ports/model-diagnostic-repository.ts`必须删除：history是ITEM-04 schema-registered Operation projection，不是第二repository。若ITEM-04最终不能提供该seam，本WO保持blocked，不退回独立store。

## 3. 架构位置与调用链

```text
App / ITEM-24
→ runtime.modelDiagnostics.testConnectivity (ACT-020 thin P1 facade)
→ closed copy + fixed profile/request/identity digest
→ ITEM-04 prepare kind=model_diagnostic
   join/replay → same ModelDiagnosticOperationHandle; all new effects 0
→ persist ITEM-04 safe diagnostic intent projection in same Operation prepare truth
→ ACT-014 readiness exact current Model
→ ACT-017 budget evaluate + ACT-008 resolution/preflight
→ Provider minimal_connectivity_v1 capability check
→ ACT-010 fixed diagnostic execution driver.prepare
   Credential authorize + ITEM-12/Host network preparation; Provider effect 0
→ ITEM-04 beginAttempt durable dispatch fence
→ ACT-012 execute once
→ existing Provider parser → metadata-only diagnostic sink
→ usage facts → ACT-013 immutable usage owner
→ ITEM-04 single terminal/reconciliation CAS + diagnostic safe projection
→ OperationHandle + ITEM-04 projection get/list
```

`get/list`调用链只到ITEM-04 read projection，network/Provider/readiness/budget/Clock mutation均0。availability不读取diagnostic history，避免循环与last-known-ready。

## 4. 技术逻辑

### 4.1 Public/domain schema v1

```ts
export interface ModelDiagnosticStartInputV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly modelRef: ExactRef<"model">;
  readonly timeoutMs: number;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export type ModelDiagnosticProviderCodeV1 =
  | "OK"
  | "MODEL_REVISION_MISSING" | "MODEL_DISABLED" | "MODEL_AVAILABILITY_UNKNOWN"
  | "DIAGNOSTIC_REASONING_CONTROL_UNSUPPORTED"
  | "CREDENTIAL_UNAVAILABLE" | "BUDGET_DENIED" | "POLICY_DENIED"
  | "NETWORK_ENFORCEMENT_UNAVAILABLE" | "ATTACHMENT_UNAVAILABLE"
  | "CONNECT_TIMEOUT" | "TOTAL_TIMEOUT" | "USER_CANCELLED"
  | "PROVIDER_UNREACHABLE" | "PROVIDER_PROTOCOL_ERROR"
  | "OUTPUT_EMPTY" | "OUTPUT_CONTRACT_VIOLATION" | "INTERRUPTED";

interface ModelDiagnosticCommonV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"model-diagnostic">;
  readonly operationRef: ExactRef<"operation">;
  readonly modelRef: ExactRef<"model">;
  readonly requestDigest: `sha256:${string}`;
  readonly checkedAtMs: number;
  readonly clockFingerprint: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type ModelDiagnosticReceiptV1 =
  | Readonly<ModelDiagnosticCommonV1 & {
      status: "reachable";
      attemptRef: ExactRef<"attempt">;
      latencyMs: number;
      providerCode: "OK";
      sideEffectState: "committed";
    }>
  | Readonly<ModelDiagnosticCommonV1 & {
      status: "unreachable";
      attemptRef: ExactRef<"attempt">;
      latencyMs: number;
      providerCode: "PROVIDER_UNREACHABLE" | "PROVIDER_PROTOCOL_ERROR" |
        "OUTPUT_EMPTY" | "OUTPUT_CONTRACT_VIOLATION";
      sideEffectState: "none" | "committed";
      causeRef?: string;
    }>
  | Readonly<ModelDiagnosticCommonV1 & {
      status: "denied";
      providerCode:
        | "MODEL_REVISION_MISSING" | "MODEL_DISABLED" | "MODEL_AVAILABILITY_UNKNOWN"
        | "DIAGNOSTIC_REASONING_CONTROL_UNSUPPORTED" | "CREDENTIAL_UNAVAILABLE"
        | "BUDGET_DENIED" | "POLICY_DENIED" | "NETWORK_ENFORCEMENT_UNAVAILABLE"
        | "ATTACHMENT_UNAVAILABLE";
      sideEffectState: "none";
      causeRef?: string;
    }>
  | Readonly<ModelDiagnosticCommonV1 & {
      status: "timed_out";
      attemptRef?: ExactRef<"attempt">;
      latencyMs: number;
      providerCode: "CONNECT_TIMEOUT" | "TOTAL_TIMEOUT";
      sideEffectState: "none" | "committed" | "unknown";
      causeRef?: string;
    }>
  | Readonly<ModelDiagnosticCommonV1 & {
      status: "cancelled";
      attemptRef?: ExactRef<"attempt">;
      latencyMs: number;
      providerCode: "USER_CANCELLED";
      sideEffectState: "none" | "committed" | "unknown";
    }>
  | Readonly<ModelDiagnosticCommonV1 & {
      status: "interrupted";
      attemptRef?: ExactRef<"attempt">;
      providerCode: "INTERRUPTED";
      sideEffectState: "unknown";
      causeRef?: string;
    }>;

export interface ModelDiagnosticListInputV1 {
  readonly modelRef?: ExactRef<"model">;
  readonly statuses?: readonly ModelDiagnosticReceiptV1["status"][];
  readonly limit: number;
  readonly cursor?: string;
}

export interface ModelDiagnosticOperationHandleV1
  extends OperationHandle<ModelDiagnosticReceiptV1> {
  readonly diagnosticRef: ExactRef<"model-diagnostic">;
}

export interface ModelDiagnosticApi {
  testConnectivity(input: ModelDiagnosticStartInputV1): Promise<ModelDiagnosticOperationHandleV1>;
  get(ref: ExactRef<"model-diagnostic">): Promise<ModelDiagnosticReceiptV1>;
  list(input: ModelDiagnosticListInputV1): Promise<StablePage<ModelDiagnosticReceiptV1>>;
}
```

`timeoutMs` integer `100..120000`。idempotency key safe ASCII `1..256` bytes。causeRef safe ASCII `1..256` bytes；SHA lowercase exact。latency safe integer `0..120000`且不得超过timeout；time safe integer。statuses按固定顺序`reachable,unreachable,denied,timed_out,cancelled,interrupted`规范化、去重，空数组拒绝。

所有数据字段closed/plain/own/enumerable；拒绝extra/symbol/inherited/accessor/class/proxy/coercion/explicit undefined/cycle/nonfinite/negative zero/alias。`signal`是唯一process control例外：不进入canonical bytes、receipt或restart，若存在必须是accepted AbortSignal seam。

### 4.2 Fixed probe profile与adapter capability

```ts
export interface ModelDiagnosticProbeProfileV1 {
  readonly schemaVersion: 1;
  readonly profileId: "minimal_connectivity_v1";
  readonly systemText: "Connectivity check. Return one ASCII K and nothing else.";
  readonly userText: "K";
  readonly maxOutputTokens: 1;
  readonly reasoningDisposition: "disabled";
  readonly tools: readonly [];
  readonly structuredMode: "none";
  readonly retryMaxAttempts: 1;
  readonly failover: "disabled";
  readonly outputUtf8BytesMax: 64;
}

export interface ProviderDiagnosticCapabilityV1 {
  readonly schemaVersion: 1;
  readonly profileId: "minimal_connectivity_v1";
  readonly reasoningDisableEncoding: string;
  readonly capabilityDigest: `sha256:${string}`;
}
```

`reasoningDisableEncoding`是adapter-version-owned closed token，不是public自由字符串；每个adapter Contract必须列出exact value/body bytes和test oracle。缺capability、不能显式关闭、Provider仍输出reasoning/tool/structured/超64-byte text时fail closed，绝不增加token或省略控制字段。

success oracle：恰好至少一个text delta，组合后trim为exact`"K"`，无reasoning/tool/extra text，adapter definite finished，Host outcome definite dispatched。finish reason/provider raw code不成为`providerCode`。

### 4.3 ITEM-04 source requirement：唯一Operation projection

候选source-internal seam；唯一实现owner必须在ITEM-04：

```ts
export interface ModelDiagnosticOperationProjectionV1 {
  readonly schemaVersion: 1;
  readonly diagnosticRef: ExactRef<"model-diagnostic">;
  readonly requestDigest: `sha256:${string}`;
  readonly modelRef: ExactRef<"model">;
  readonly timeoutMs: number;
  readonly receipt?: ModelDiagnosticReceiptV1;
}

export interface ModelDiagnosticOperationPortV1 {
  prepare(input: Readonly<{
    operationId: string;
    diagnosticRef: ExactRef<"model-diagnostic">;
    sessionRef: ExactRef<"session">;
    requestDigest: `sha256:${string}`;
    modelRef: ExactRef<"model">;
    timeoutMs: number;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    disposition: "new" | "join_running" | "replay_terminal";
    handle: ModelDiagnosticOperationHandleV1;
    operation: OperationSnapshot;
  }>>;
  commitProjection(input: Readonly<{
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    expectedAttemptRevision?: number;
    projection: ModelDiagnosticOperationProjectionV1;
    terminal: "completed" | "failed" | "cancelled" | "reconciliation_required";
    idempotencyKey: string;
  }>): Promise<OperationSnapshot>;
  get(ref: ExactRef<"model-diagnostic">): Promise<ModelDiagnosticReceiptV1>;
  list(input: ModelDiagnosticListInputV1): Promise<StablePage<ModelDiagnosticReceiptV1>>;
}
```

接口名是consumer要求，不授权ITEM-03实现。ITEM-04可以采用byte-equivalent generic schema registration；必须把intent/projection与Operation CAS同一truth持久化。`commitProjection`不能先写第二row再猜Operation winner；CAS loser不覆盖winner。list cursor由ITEM-04/Host唯一签发，query fingerprint绑定normalized modelRef/statuses；允许单raw-page sparse/empty，不overscan。

### 4.4 Fixed execution driver

```ts
export interface ModelDiagnosticExecutionDriverV1 {
  prepare(input: Readonly<{
    schemaVersion: 1;
    operationRef: ExactRef<"operation">;
    sessionRef: ExactRef<"session">;
    modelRef: ExactRef<"model">;
    requestDigest: `sha256:${string}`;
    timeoutMs: number;
    profile: ModelDiagnosticProbeProfileV1;
  }>): Promise<Readonly<{
    attemptRef: ExactRef<"attempt">;
    preparationDigest: `sha256:${string}`;
    dispatchGuardDigest: `sha256:${string}`;
  }>>;
  execute(input: Readonly<{
    attemptRef: ExactRef<"attempt">;
    preparationDigest: `sha256:${string}`;
    dispatchFenceDigest: `sha256:${string}`;
    signal?: AbortSignal;
  }>): Promise<Readonly<{
    outcome: "reachable" | "unreachable" | "timed_out" | "cancelled" | "unknown";
    providerCode: ModelDiagnosticProviderCodeV1;
    sideEffectState: "none" | "committed" | "unknown";
    started: ClockReading;
    completed: ClockReading;
    causeRef?: string;
  }>>;
}
```

driver只组合accepted ACT-008/010/012/013/017 seams；不保存state或输出text。metadata sink验证exact`K`后立即丢弃copied bytes，journal只写profile/result digest、byte count和safe code，不写prompt/response。

### 4.5 Canonical identity与preimages

```text
probeProfileDigest = SHA256(
  UTF8("prologue-model-diagnostic-profile-v1\0")
  || FRAME(UTF8(profileId)) || FRAME(UTF8(systemText)) || FRAME(UTF8(userText))
  || FRAME(ASCII_DECIMAL(1)) || FRAME(UTF8("disabled"))
  || FRAME(UTF8("none")) || FRAME(ASCII_DECIMAL(1)) || FRAME(ASCII_DECIMAL(64))
)

diagnosticRequestDigest = SHA256(
  UTF8("prologue-model-diagnostic-request-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(canonicalExactRefBytes(modelRef,"model"))
  || FRAME(ASCII_DECIMAL(timeoutMs))
  || FRAME(UTF8(probeProfileDigest))
)

diagnosticIdentityDigest = SHA256(
  UTF8("prologue-model-diagnostic-identity-v1\0")
  || FRAME(UTF8(runtimeOwnerNamespaceDigest))
  || FRAME(UTF8(idempotencyKey))
)

operationId = "diag-op-" + LOWER_HEX(diagnosticIdentityDigest)
diagnosticRef = { kind:"model-diagnostic", id:"diag-" + LOWER_HEX(diagnosticIdentityDigest), revision:1 }

diagnosticReceiptDigest = SHA256(
  UTF8("prologue-model-diagnostic-receipt-v1\0")
  || FRAME(canonicalReceiptBytesExcludingReceiptDigest)
)
```

raw key只进入identity preimage和ITEM-04 prepare input；不进入request/receipt/error/log。same owner+key必得同Operation/diagnostic ref；same request join/replay，different request由ITEM-04 ledger在readiness/Clock/network前`IDEMPOTENCY_CONFLICT`。signal、owner raw value、Clock monotonic、prompt/body、Provider raw code不进入receipt bytes。

## 5. Contract

### 5.1 `testConnectivity`固定顺序

1. closed validate/copy input与fixed profile；失败全部source 0。
2. 计算request/identity/ref；`operations.prepare`一次。join/replay立即返回same handle，后续0。
3. pre-aborted signal走Operation cancel projection，readiness/budget/Provider 0。
4. ACT-014 exact readiness一次；非ready提交denied safe projection，network 0。
5. ACT-017 active budget一次；deny提交denied，resolution/network 0。
6. exact resolution + provider diagnostic capability；unsupported/disabled/stale提交denied。
7. driver.prepare：Credential authorize + Policy/enforcement preparation；Provider 0。
8. ITEM-04 beginAttempt/fence CAS；loser execute 0，返回winner handle/projection。
9. driver.execute至多一次；Host monotonic timeout/cancel，metadata sink只验证K。
10. usage由ACT-013记录reported/estimated/unknown，reasoning token必须0；不能证明时usage unknown。
11. 构造safe receipt，ITEM-04 commitProjection terminal CAS一次。unknown→reconciliation/interrupted；其他按第5.3表。

任何步骤失败不自动retry、不生成新key/Operation、不中途切Model/provider/endpoint。projection CAS response loss只query原Operation；不得再次execute。

### 5.2 `get/list`

- `get` closed exact ref→ITEM-04 projection get一次。absent/foreign/malformed同形`MODEL_DIAGNOSTIC_NOT_FOUND`；prepared/running尚无receipt时返回`MODEL_DIAGNOSTIC_INTERRUPTED`或accepted nonterminal status，不伪造unreachable。
- `list` normalize filters→ITEM-04 projection list一次；preserve order/snapshotDigest/nextCursor。每个row closed validate；malformed whole page `MODEL_DIAGNOSTIC_PERSISTENCE_FAILED`，不跳过坏row。
- get/list的availability/budget/resolution/Clock/network/Provider/usage/write均0。cursor single-use/restart失效，不自动第一页。

### 5.3 Outcome、Operation terminal与public error唯一表

| diagnostic outcome | Operation state | typed receipt | handle terminal code |
|---|---|---|---|
| reachable | completed | reachable/committed | none |
| definite Provider/protocol/output failure | completed | unreachable/none或committed | none；这是成功完成的诊断结果 |
| readiness/capability/budget/policy definite deny | failed | denied/none | `MODEL_DIAGNOSTIC_DENIED`或`MODEL_DIAGNOSTIC_CAPABILITY_UNSUPPORTED` |
| Host definite timeout | failed | timed_out/known sideEffect | `MODEL_DIAGNOSTIC_TIMEOUT` |
| user cancel winner | cancelled | cancelled/known sideEffect | `MODEL_DIAGNOSTIC_CANCELLED` |
| dispatch/result/terminal truth无法证明 | reconciliation_required | interrupted/unknown | `MODEL_DIAGNOSTIC_INTERRUPTED` |

request级error union：

```ts
type ModelDiagnosticErrorCodeV1 =
  | "MODEL_INPUT_INVALID" | "IDEMPOTENCY_CONFLICT"
  | "MODEL_DIAGNOSTIC_NOT_FOUND" | "MODEL_DIAGNOSTIC_CAPABILITY_UNSUPPORTED"
  | "MODEL_DIAGNOSTIC_DENIED" | "MODEL_DIAGNOSTIC_TIMEOUT"
  | "MODEL_DIAGNOSTIC_CANCELLED" | "MODEL_DIAGNOSTIC_INTERRUPTED"
  | "MODEL_DIAGNOSTIC_PERSISTENCE_FAILED" | "CURSOR_INVALID";
```

priority：input→idempotency→not-found/cursor→capability→readiness/budget/policy deny→timeout→cancel→interrupted→persistence contradiction。terminal race由Operation CAS winner重排：definite Provider terminal先赢则late cancel/timeout不得覆盖；cancel/timeout fence先赢则late frames丢弃。

error own keys exact`name,code,retry,recovery`，可选仅`modelRef/operationRef/causeRef`；message=code、stack undefined、frozen。raw Provider/Host/Policy/Store cause只投影safe causeRef。retry：interrupted/persistence只能reconcile原Operation；显式新diagnostic必须新key，绝不`same_operation` execute。

### 5.4 Deadline、cancel与worker

- `totalMs=timeoutMs`；`connectMs=min(10000,timeoutMs)`；`idleMs=timeoutMs`。全部由Host monotonic Clock执行，application不setTimeout/Date.now。
- public signal只forward到本次driver；handle.cancel汇入同一Operation cancel coordinator。pre-abort仍留下same-key cancelled truth，network 0。
- service不能用floating Promise启动长任务。ITEM-04/Runtime必须提供accepted operation runner：返回handle前已durable注册executor ownership；restart只恢复status/reconcile，绝不自动execute diagnostic。
- Provider terminal、timeout、cancel、Host unknown和projection failure都经一个Operation CAS；late frame/callback不写event/receipt/usage第二次。

### 5.5 Safety与redaction

- 固定prompt是source constant，public不能覆盖；即使固定也不进入receipt/history/log/event safe payload。
- response bytes最大64且只在metadata sink working copy验证exact K；finally归零/丢弃，不生成ResultResource。
- providerCode只来自closed union；raw status/finish reason/body/stack/DNS/TLS/endpoint/header/credential token不跨边界。
- diagnostic不放宽private-network、redirect、loopback或endpoint policy，不消费App boolean；Policy/Host取现有最严格交集。
- Mock共享profile/validator/mapping/race；不声称真实network、reasoning control、Host deadline、credential secrecy或OS enforcement。

## 6. 行为与边界

### 6.1 Idempotency、CAS与concurrency

- Operation ledger是唯一same-key truth；ITEM-03没有Map/lock/repository。并发same request一个new、其余join；different request全冲突、Provider count最多1。
- Model update/delete与readiness/resolution guard按exact winner：mutation先赢deny，fence先赢使用冻结receipt；不silent latest。
- Policy revoke/capability loss在execute assert前赢→request 0；execute fence先赢仍需每touch assert，后续loss终止并产生definite/unknown安全结果。
- cancel/timeout/Provider terminal使用Operation CAS；每组race两个winner结果均固定，不能“二者皆可”。
- usage append与terminal race复用ACT-013规则；诊断不会因usage projection失败把Provider请求重发。

### 6.2 Crash、response loss与restart

- prepare前crash无truth；same input可重新调用。
- Operation prepare后/dispatch fence前crash：restart可证明sideEffect none，显式same-key恢复为cancelled/denied或interrupted投影，Provider 0。
- fence后/execute前crash：只有Host inspect证明known-not-dispatched才可完成none；否则interrupted/unknown，绝不execute。
- execute response loss、Provider terminal后projection CAS前crash：只inspect existing Host/Operation/usage facts；无法证明即interrupted，不自动补请求。
- projection commit response loss：get/replay原Operation；receipt已存在则返回byte-equivalent，不第二commit或execute。
- restart旧AbortSignal、network lease、credential token、attachment callback均不恢复。history可读；新诊断必须新key和fresh Operation。
- get/list/cursor failure零外部effect；不repair/drop corrupt row或fallback live query。

### 6.3 Exact denylist

禁止：direct Store/repository/AtomicStore、independent diagnostic phase row、module Map/mutex/queue、background timer/floating promise、second cursor/Operation/Event/Usage owner、public prompt/options/network override、reasoning omission heuristic、provider/model/endpoint brand branch、fetch/Tauri invoke、raw callback/secret/token/body/path、auto retry/failover、diagnostic→availability ready feedback、Date.now/Math.random、`any`/open record/`as unknown as`。

## 7. 验收

### 7.1 FX-ITEM-03-011 closed fixture

JSON root/nested objects/unions全部`additionalProperties:false`；SHA/refs/receipts/call counts全部literal。`null`只表达production optional property absent，JSON无undefined。

```ts
interface FxModelDiagnosticV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-03-011";
  readonly profile: ModelDiagnosticProbeProfileV1;
  readonly seeds: readonly FxDiagnosticSeed[]; // exactly 6
  readonly cases: readonly FxDiagnosticCase[]; // exactly 48
}

interface FxDiagnosticSeed {
  readonly seedId: "ready" | "disabled" | "missing" | "reasoning-unsupported" |
    "policy-denied" | "provider-failure";
  readonly sessionRef: ExactRef<"session">;
  readonly modelRef: ExactRef<"model">;
  readonly requestDigest: `sha256:${string}`;
}

type FxDiagnosticStep =
  | Readonly<{ kind: "start"; seedId: FxDiagnosticSeed["seedId"]; key: string; timeoutMs: number }>
  | Readonly<{ kind: "cancel"; winner: "cancel" | "terminal" }>
  | Readonly<{ kind: "timeout"; winner: "timeout" | "terminal" }>
  | Readonly<{ kind: "fault"; point: "after_operation_prepare" | "after_fence" |
      "after_execute" | "after_provider_terminal" | "after_projection_commit" }>
  | Readonly<{ kind: "restart_same_owner" }>
  | Readonly<{ kind: "get"; ref: ExactRef<"model-diagnostic"> }>
  | Readonly<{ kind: "list"; modelSeedId: FxDiagnosticSeed["seedId"] | null;
      statuses: readonly ModelDiagnosticReceiptV1["status"][] | null; limit: number; cursor: string | null }>
  | Readonly<{ kind: "race"; race: "same-key" | "model-mutation" | "policy-revoke";
      winner: "left" | "right" }>;

interface FxDiagnosticCase {
  readonly caseId: string;
  readonly category: "positive" | "negative" | "recovery" | "concurrency" | "security";
  readonly steps: readonly FxDiagnosticStep[]; // 1..8
  readonly expected: Readonly<{
    operationState: OperationState | null;
    receipt: ModelDiagnosticReceiptV1 | null;
    errorCode: ModelDiagnosticErrorCodeV1 | null;
    pageSnapshotDigest: `sha256:${string}` | null;
    nextCursor: string | null;
    calls: Readonly<{
      operationPrepare: number; readiness: number; budget: number; resolution: number;
      credentialAuthorize: number; policyPrepare: number; beginAttempt: number;
      providerExecute: 0 | 1; usageAppend: 0 | 1; projectionCommit: number;
      operationQuery: number; networkRetry: 0; diagnosticStoreWrite: 0;
      reasoningTokens: 0; rawBodyPersist: 0;
    }>;
  }>;
}
```

每case fresh deterministic Operation/Clock/Host scripts；cases不共享cursor/ledger。Rust fake只按fixture schedule返回closed dispatch truth，不能读取fixture expected receipt来决定production result。

### 7.2 Exact 48 cases

| IDs | 类别 | Oracle |
|---|---|---|
| `DIA-01-reachable`～`DIA-08-fixed-output-discard` | positive | reachable、definite unreachable/deny、get/list、same-key replay、reasoning tokens0、exact K且body不持久化 |
| `DIA-09-invalid-input`～`DIA-28-projection-malformed` | negative | extra prompt/options、timeout bounds、missing/disabled/unknown、capability/reasoning、Credential/Policy/Host/budget、resolution/attachment、protocol/empty/overflow/raw-code、cursor/projection全部按第5节 |
| `DIA-29-crash-before-prepare`～`DIA-36-projection-recovery` | recovery | prepare前、prepare后、fence后、execute response-loss、Provider terminal前后、projection response-loss、restart interrupted；Provider replay0 |
| `DIA-37-same-key-left`、`DIA-38-same-key-right` | concurrency | one new/one join；call count1；different request conflict在独立negative row |
| `DIA-39-cancel-left`、`DIA-40-cancel-right` | concurrency | cancel/terminal两个CAS winner exact；late side effect不覆盖 |
| `DIA-41-timeout-left`、`DIA-42-timeout-right` | concurrency | timeout/terminal两个winner exact；Host monotonic唯一 |
| `DIA-43-model-mutation-left`、`DIA-44-model-mutation-right` | concurrency | mutation先赢deny；fence先赢exact frozen model |
| `DIA-45-policy-revoke-left`、`DIA-46-policy-revoke-right` | concurrency | revoke先赢executor0；execute先赢仍per-touch assert |
| `DIA-47-redaction`、`DIA-48-owner-scan` | security | fixture/error/event/history无敏感；无second store/cursor/operation/network owner |

编号范围必须逐ID展开为fixture exact string，不允许运行时按range生成；其中`DIA-09～28`固定20项、`29～36`固定8项。

### 7.3 Exact allowlist

BLOCK全部关闭后唯一allowlist：

- `packages/sdk/src/model/domain/model-diagnostic.ts` (`create_only`)
- `packages/sdk/src/model/application/model-diagnostics.ts` (`create_only`)
- `packages/sdk/test/fixtures/item-03/model-diagnostic-v1.json` (`create_only`)
- `packages/sdk/test/item-03/model-diagnostics.test.ts` (`create_only`)
- `crates/prologue-host-tauri/tests/item_03_model_diagnostic.rs` (`create_only`)

不得修改Provider/ModelCall/network/Operation/Policy/Usage production files、`ports/model-diagnostic-repository.ts`、Cargo/manifest/ACL/build.rs、public/testing entrypoint、UI、其他fixture。所有upstream修订由其owner独立WO完成后，本Action只消费。

### 7.4 Direct zero-drift argv

cwd均`/Users/yijunwang/code/prologue`：

```text
["node","--input-type=module","-e","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));if(x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-03-011'||x.seeds.length!==6||x.cases.length!==48||new Set(x.cases.map(c=>c.caseId)).size!==48)process.exit(1);","packages/sdk/test/fixtures/item-03/model-diagnostic-v1.json"]

["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/model-diagnostics.test.ts"]

["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/model-diagnostic.ts","packages/sdk/src/model/application/model-diagnostics.ts","packages/sdk/test/item-03/model-diagnostics.test.ts"]

["cargo","test","--locked","-p","tauri-plugin-prologue-host","--test","item_03_model_diagnostic","--","--test-threads=1"]

["node","--input-type=module","-e","import fs from 'node:fs';const s=process.argv.slice(1).map(p=>fs.readFileSync(p,'utf8')).join('\\n');const bad=[/\\bDate\\.now\\b/,/\\bMath\\.random\\b/,/\\bfetch\\s*\\(/,/\\binvoke\\s*\\(/,/\\bnew\\s+Map\\b/,/model-diagnostic-repository/,/reasoningDisposition\\s*:\\s*['\"]optional['\"]/,/reasoningDisposition\\s*:\\s*['\"]required['\"]/,/\\bas unknown as\\b/];if(bad.some(r=>r.test(s)))process.exit(1);","packages/sdk/src/model/domain/model-diagnostic.ts","packages/sdk/src/model/application/model-diagnostics.ts","packages/sdk/test/item-03/model-diagnostics.test.ts"]
```

timeout：Node/TS/static 120s、Vitest 240s、Cargo 600s。Cargo只在accepted workspace/package/test target存在后运行；不得改argv使不存在的目标“通过”。此外运行Plan P1 aggregate VAL-ITEM-03-007/009，但aggregate不能替代本页focused gates。

### 7.5 Definition of Done

- [ ] `DOD-D01` BLOCK-01～13全部由唯一owner上收，source exports/preimages/error/state与本页byte-consistent。
- [ ] `DOD-D02` Provider semantic version确实证明reasoning disabled；未证明的adapter capability unsupported/provider count0。
- [ ] `DOD-D03` ITEM-04是唯一Operation/projection/cursor owner，Plan移除diagnostic repository并接受五文件scope。
- [ ] `DOD-01` 48 literal cases全执行；positive/negative/recovery/concurrency/security call counts exact。
- [ ] `DOD-02` same-key join/replay、different-input conflict、五类race两个winner、五个crash窗口无第二request。
- [ ] `DOD-03` fixed K/max1/reasoning disabled/no Tool/no retry/no failover；reasoningTokens=0、rawBodyPersist=0。
- [ ] `DOD-04` usage/budget/Policy/Host/Operation正常owner链完整；unknown side effect只reconcile。
- [ ] `DOD-05` receipt/history/error/event detached/deep-frozen/redacted，get/list零外部effect。
- [ ] `DOD-06` 五个direct gate与P1 aggregate通过；public P1 export/API report由ACT-020关闭。
- [ ] `DOD-07` mutation-kill删除fixed profile、reasoning capability、fence、single execute、terminal CAS、unknown-no-replay或projection cursor binding时suite失败。

## 8. 失败与恢复

第6.2节是唯一crash/response-loss/restart语义。失败不回滚Provider请求：definite terminal写safe projection；unknown进入ITEM-04 reconciliation；projection/usage写失败不触发网络补偿。mock通过不能替代Host network、reasoning encoding、Policy enforcement或crash窗口证明。

handoff只报告：五文件diff、accepted source revision、48 case和direct gate结果、未关闭blocker。不得新增结果归档目录、修改roadmap状态或把P1诊断作为P0/M2完成条件。

## 9. 开工顺序

1. Sol依序关闭ITEM-04 projection、ACT-010/012 driver、Provider reasoning capability、ACT-014 readiness、usage/budget和Plan blockers。
2. 主Session核对所有真实producer accepted、Cargo target存在、五文件scope无并发冲突。
3. 只有本页`ready / ready`才交Luna Max实现。
4. 实现若需要独立diagnostic store/phase/cursor、public prompt/options/network override、provider special case、floating worker、direct network/Store、auto retry或第六个文件，立即停止并标记`contract_review_required`。
