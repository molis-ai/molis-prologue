# WO-ITEM-03-010 技术任务书

> 这是本 Work Order 的唯一设计入口。逐任务审计已经完成，但 Operation/Attempt fence、Tool freeze、safe streaming 与 transport source 尚未形成 fixed point；第 4～8 节是必须上收的目标设计，不授权执行者先写产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-010` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / call-options target schema `1` / model-call target schema `1` |

## 0. 当前裁决与精确 blockers

**不可开始开发。** 现有 Contract 能说明“ModelCall 应经过 ITEM-04”，但不能让一个 runtime 在不补猜 owner、revision、dispatch outcome 或正文通道的情况下完成这条链。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-010-01` | Plan 只列 `WO-ITEM-04-009`；该 WO 实际交付 recovery classifier/status。真正产出 Operation、journal、ResultResource 的 `WO-ITEM-04-004/005/007` 均仍为 `incomplete / blocked` | ITEM-04；ITEM-03 Plan 只修正依赖投影 | `WO-ITEM-04-004/005/007` 分别达到 design `ready`，Plan 把它们列为direct source；`WO-ITEM-04-009`只能作为recovery gate，不能冒充command producer |
| `BLOCK-03-010-02` | CTR-ITEM-04-002 的 `OperationSnapshot` 无revision却要求 `expectedOperationRevision`；`AttemptSnapshot` 无revision却要求 `expectedAttemptRevision`；`prepare`不区分new/join/terminal replay，不返回可用handle；prepared validation failure有transition却无command；Operation/Attempt ID与event-stream ref由谁mint未冻结 | ITEM-04 Operation application/repository | 冻结一个可执行的prepare outcome、prepared Attempt reservation、revision-bearing snapshots、pre-dispatch fail、handle factory与ID/ref owner；同key replay必须零新Attempt/dispatch |
| `BLOCK-03-010-03` | `WO-ITEM-03-008`仍未冻结resolution receipt identity、attachment use lease与dispatch-time record guard；当前receipt只有opaque capability fingerprint，ACT-010无法逐字段复验Model与adapter能力 | ITEM-03 ACT-008 + ITEM-06/12/04 source owners | 关闭WO-008全部blocker；accepted receipt/use lease必须提供本页第4节需要的exact capability projection和fence guard，不创建第二resolution row |
| `BLOCK-03-010-04` | `WO-ITEM-03-009`仍未冻结public input→resolved input、pre-I/O message-intent fingerprint、ResultResource metadata bind/use guard与真实multipart consumer；ACT-010无法在Operation replay前计算command identity，也无法把resolved resource guard交给fence | ITEM-03 ACT-009 + ITEM-04 Resource/fence | 关闭WO-009全部blocker；accepted pure message-intent fingerprint、`ResolvedModelInputV1`与resource guards分别服务idempotency和同一Attempt fence |
| `BLOCK-03-010-05` | `ModelToolDefinition[]`由caller直接提交，当前无owner/Runtime-scoped Tool snapshot/freeze producer、use guard、duplicate ref/name规则或delete-vs-fence语义；这违反SEC-14且无法证明`MODEL_TOOL_DEFINITION_STALE` | ITEM-14 Tool registry + ITEM-06 freeze；ITEM-03只投影 | 冻结metadata-only `FrozenModelToolBundleV1`或等价窄seam：exact ref/revision/name/description/schema fingerprint/snapshot digest/use guard；Attempt fence原子复验scope/guard，ACT-010不读Tool repository/attachment |
| `BLOCK-03-010-06` | options缺全局bounds、absent/default语义、`options.maxOutputTokens`与`budget.maxOutputTokens`关系、Anthropic required max-token语义、success receipt中`unsupportedFields`语义、tool choice/parallel false语义及canonical preimage | ITEM-03 / CTR-ITEM-03-004、BEH-ITEM-03-021 | 接受第4.3、5.1～5.3节closed规则并同步Contract/error/version；任何显式值不clamp/drop/provider-default |
| `BLOCK-03-010-07` | ACT-010先于ACT-012，但现有 `ModelNetworkHostPort.dispatch(): AsyncIterable`既没有preflight authorization，也不能区分`known_not_dispatched`、`dispatched`与response-loss `unknown`；Credential/Policy lease也无法纳入Attempt fence | ITEM-03 ACT-012 + ITEM-12 enforcement；ACT-010只消费 | 接受第4.5节两阶段consumer Port或byte-equivalent方案；`prepare`零Provider effect，`execute`只可在fence后，opening outcome closed且Host可对账 |
| `BLOCK-03-010-08` | Provider event含正文`text_delta/reasoning_metadata/tool arguments`，ITEM-04 journal明确禁止正文/raw frame；当前又没有owner-authorized live content stream或ResultResource staging sink，terminal resource publish与journal/Attempt settle也无原子边界 | ITEM-04 Resource/Event owner + ITEM-03 event projection | 冻结唯一output sink/live delivery方案和safe event projection；正文只进入受控content channel/ResultResource，journal只含bounded ref/count/digest；publish/terminal窗口可恢复且不双写 |
| `BLOCK-03-010-09` | `start<T>`允许phantom `T`，但`structuredMode`、optional `outputValidator`与terminal `T`的关系未冻结；ACT-011后置，ACT-010无法证明未验证object可作为typed result | ITEM-03 CTR-004 / ACT-011 / ACT-019 facade | 冻结第4.6节output-mode seam与public overload/projection；`none`返回closed raw result，typed result必须有exact Contract+validator attachment且由ACT-011验证 |
| `BLOCK-03-010-10` | virtual clock虽写入CTR-004 Mock描述，ACT-010依赖没有accepted Clock/timer owner；connect/idle/total/cancel/terminal竞态与Host timeout的单一裁决者未冻结 | ITEM-02 Clock + ITEM-03 ACT-010/012 | 接受第4.7节deadline owner：Clock只采accepted monotonic reading，Host执行connect/idle/total，application只做一次terminal CAS；restart不恢复旧AbortSignal |
| `BLOCK-03-010-11` | FX-006/FX-016已登记但无closed case schema/count，ACT-010无focused Node/Vitest/strict TS/allowlist gate | ITEM-03 Plan | 接受第7节两个fixture schema、六文件allowlist与五个direct gate，并分配focused validation IDs |

解锁顺序固定为：先关闭ITEM-04/06/12/14 source（`01/02/05/07/08/10`），再关闭WO-008/009（`03/04`），最后上收ITEM-03本地规则（`06/09/11`）。十一项全部accepted后才可把设计状态改为`ready`；执行还必须等待所有真实producer实现accepted。

## 1. 功能与目标

本任务是Model调用的唯一application orchestrator。它把一个already-closed用户意图绑定到唯一Operation/Attempt，完成resolution/input/Tool/options/output-mode preflight，准备Provider request，在所有guards同时进入durable dispatch fence后才调用transport，并把流、资源、usage摘要和terminal结果交回各自唯一owner。

用户结果：

- 同一`idempotencyKey + commandFingerprint`只产生一个Operation和至多一个P0 dispatch；running调用join，terminal调用local replay。
- unsupported option、stale Tool/resource/model、structured capability不足、budget deny、Credential/Policy unavailable全部在dispatch fence前失败，Provider call count=0。
- cancel/connect/idle/total timeout、Provider terminal、journal/resource failure与caller race只有一个terminal CAS winner；late frames不改变结果。
- dispatch fence后无法证明Provider结果时进入`reconciliation_required`，不自动创建第二个可能计费的请求。
- Runtime与scripted transport共用同domain validator、preimage、state reducer和error projection；scripted实现不声称真实network/secret/Host durability。

非目标：

- 不实现真实network/Credential注入/Policy enforcement（ACT-012），不实现structured syntax/schema/semantic validator（ACT-011），不追加immutable usage ledger（ACT-013），不做automatic retry/failover（ACT-018）。
- 不直接new/persist Operation、Attempt、Event或ResultResource，不读其repository/Store，不mint sequence/cursor/resource manifest。
- 不读取secret、endpoint、authorization/header、raw path、resource bytes，不把Provider raw frame/body/error写入public error或journal。
- 不建立第二Tool/Model/Resource freeze registry、第二event emitter、第二terminal latch或module-global idempotency Map。
- 不联网，不要求真实Provider key，不修改任何built-in adapter或public facade。

需求：`M-02`、`M-05`、`M-07`、`M-08`、`S-04`、`S-05`、`REL-02`、`REL-05`、`REL-06`、`SEC-01`、`SEC-04`、`SEC-05`、`SEC-14`。行为：`BEH-ITEM-03-005/006/007/008/012/021`。

## 2. 必要背景与系统边界

### 2.1 accepted source fixed point

| source | 本任务只消费 |
|---|---|
| WO-ITEM-03-001/002/003/004 | canonical Provider request/frame/event/result、exact adapter、safe ProviderFailure；不修改parser或descriptor |
| WO-ITEM-03-008 | immutable resolution-use receipt、Model/adapter capabilities、attachment lease与dispatch guard |
| WO-ITEM-03-009 | resolved messages/resource bindings/messages fingerprint与resource guards |
| WO-ITEM-04-004 | prepare/join/replay、prepared Attempt、revision/CAS、dispatch fence、settle/unknown、OperationHandle |
| WO-ITEM-04-005 | sole canonical safe journal append；sequence/cursor/ref由ITEM-04拥有 |
| WO-ITEM-04-007 | output staging/publish、ResultResource ref与resource-use guard |
| ITEM-14 + ITEM-06 accepted Tool freeze source | `FrozenModelToolBundleV1`与fence guard；不提供execute capability |
| CTR-ITEM-02-002/003/004 | ExactRef/SHA、AtomicStore语义与accepted Clock；本任务不复制实现 |
| ACT-ITEM-03-011 consumer seam | structured mode prepare/final validation；ACT-010只定义窄consumer边界 |
| ACT-ITEM-03-012 consumer seam | Credential/Policy/network两阶段dispatch；ACT-010只有scripted test double |

任一source export/path/signature/preimage/error/state漂移时停止，不写shim、overload、`as unknown as`、local Map、fake lease或direct repository fallback。

### 2.2 owner与文件职责

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `domain/model-call.ts` | closed intent/preflight/dispatch/terminal values、option/Tool checks、canonical bytes/digests、pure reducer、safe error projection | I/O、Clock、AbortController、Operation/Event/Resource persistence、adapter/network |
| `application/call-model.ts` | 唯一控制顺序、只调用accepted capabilities、single-terminal coordinator、handle返回 | direct Store/repository、ID/sequence mint、secret/network、parser、automatic retry |
| `model-call-races-v1.json` | FX-006 independent literal call-count/fence/race/recovery oracle | raw prompt/response/secret/header、production helper生成expected |
| `model-call-options-v1.json` | FX-016 independent literal option/Tool/preimage oracle | provider-name heuristic、dynamic defaults、production helper生成expected |
| `model-call.test.ts` | orchestration/Operation/transport/resource/event/recovery tests | 第二state machine、real network/Host claim |
| `model-call-options.test.ts` | pure closed validator/preimage/capability mutation-kill | 改adapter/source Contract、联网 |

ITEM-04始终是Operation/Attempt/Event/ResultResource唯一writer；ITEM-14/06始终是Tool truth owner；ITEM-12/Host始终是network enforcement owner。ACT-010只拥有ModelCall用例与pure request policy。

## 3. 架构位置与调用链

```text
App / Function / Agent
→ future runtime.modelCalls.start (ACT-019 thin facade)
→ synchronous closed copy + ModelCall intent fingerprint
→ ITEM-04 Operation.prepare-or-replay + prepared Attempt reservation
   replay/join → existing OperationHandle，后续调用0
→ WO-008 resolution use + WO-009 input/resource bind + ITEM-14 Tool freeze
→ ACT-011 output-mode prepare + option/Tool/budget preflight
→ exact ProviderAdapter.prepare (pure request bytes)
→ ACT-012 ModelCallDispatchPort.prepare
   Credential authorize + ITEM-12 enforcement lease，Provider effect=0
→ ITEM-04 beginAttempt
   atomically recheck resolution/resource/Tool/credential/policy guards
→ ModelCallDispatchPort.execute
→ ProviderWireFrame → exact adapter.consume/finalize
→ ITEM-04 output sink + safe CanonicalEventJournal append
→ ITEM-04 settleAttempt or markAttemptUnknown
→ existing OperationHandle<T>
```

硬顺序是`prepare Operation → complete preflight → prepare authorization → durable fence → execute once → terminal once`。任何分支都不得先调用Provider再补fence，也不得把preflight bool当作durable guard。

## 4. 技术逻辑

本节是待上收target。source未accepted前，类型名只表达消费要求，不允许在ACT-010本地实现其owner。

### 4.1 本任务拥有的closed domain values

```ts
export interface ModelCallIntentV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly resolutionReceiptDigest: `sha256:${string}`;
  /** Pure fingerprint over caller text/resource refs/Tool history before any resource I/O. */
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly toolDefinitionsFingerprint: `sha256:${string}`;
  readonly structuredModeIntentFingerprint: `sha256:${string}`;
  readonly requestedOptionsFingerprint: `sha256:${string}`;
  readonly timeoutsFingerprint: `sha256:${string}`;
  readonly budgetFingerprint: `sha256:${string}`;
  readonly failoverPolicyRef?: ExactRef<"failover-policy">;
  readonly outputValidatorFingerprint?: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
}

export interface ModelCallPreflightReceiptV1 {
  readonly schemaVersion: 1;
  readonly commandFingerprint: `sha256:${string}`;
  readonly resolutionReceiptDigest: `sha256:${string}`;
  readonly messagesFingerprint: `sha256:${string}`;
  readonly toolDefinitionsFingerprint: `sha256:${string}`;
  readonly optionResolution: ModelOptionResolutionReceipt;
  readonly structuredOutputFingerprint: `sha256:${string}`;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly requestMetadataBytes: number;
  readonly guardSetDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type ModelCallReducerPhase =
  | "prepared" | "preflighted" | "fenced" | "dispatching"
  | "receiving" | "settling" | "terminal" | "unknown";

export type ModelCallTerminalV1 =
  | Readonly<{
      kind: "completed";
      resultResourceRefs: readonly ExactRef<"result-resource">[];
      providerResultFingerprint: `sha256:${string}`;
      terminalFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "failed";
      errorCode: ModelDomainError["code"];
      retryEligible: boolean;
      causeRef?: string;
      terminalFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "cancelled";
      reasonCode?: string;
      terminalFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "reconciliation_required";
      reasonCode: string;
      causeRef?: string;
      terminalFingerprint: `sha256:${string}`;
    }>;
```

所有values都是closed plain own-enumerable graph、fresh copy、deep frozen；拒绝extra/missing/symbol/inherited/accessor/class/proxy/coercion/explicit undefined/nonfinite/negative zero/cycle。`AbortSignal`是application-only capability：入口同步读取一次并保存identity，不进入domain graph、fingerprint、持久化或日志。

### 4.2 source-owned inputs必须具备的最小shape

ACT-010不得重声明下列实体，只能从accepted source import：

- `ModelResolutionUseReceiptV1`：exact Model/Credential/adapter refs、provider id/model name、model+adapter capability projections、attachment use lease、record guard、receipt digest。
- WO-009 pure input source：在任何I/O前从caller text/resource refs/Tool history生成`messageIntentFingerprint`；`ResolvedModelInputV1`另含resolved messages、resource bindings/guards与`messagesFingerprint`。两者不可混用，正文graph不写journal。
- `FrozenModelToolBundleV1`：保持caller order的definitions、unique exact refs/names、schema/snapshot fingerprints、guard set、bundle digest；没有attachment/execute capability。
- ITEM-04 prepare outcome：`new | join_running | replay_terminal` closed discriminant；new分支带OperationHandle、revision-bearing Operation和prepared Attempt，其他分支只返回existing handle。
- ITEM-04 output sink：只有owner-authorized append/finalize/abort capability，publish后返回exact ResultResource refs；无raw repository/path/chunk manifest。

这些shape有任何一项缺失都按第0节回到唯一owner，禁止在`model-call.ts`创建local substitute。

### 4.3 options与Tool closed policy target

P0 target规则必须整体accepted，不能挑一部分实现：

- `maxOutputTokens`为integer `1..2147483647`；`temperature` finite `0..2`；`topP` finite `0..1`；`seed`为integer `-2147483648..2147483647`且非negative zero。
- `stopSequences`显式存在时items `1..64`，每项UTF-8 `1..1024` bytes，总bytes `1..16384`；保持顺序与duplicate，不trim/dedupe。
- absence不等于provider default：除Tool字段外effective保持absent。Tool definitions为空时effective choice固定`none`且parallel=false；非空且caller未给choice时固定`auto`且parallel=false。这个SDK default必须进入receipt/preimage。
- `options.maxOutputTokens`是Provider request值；`budget.maxOutputTokens`只是上限。二者都存在时前者必须`<=`后者；budget不会静默clamp或补一个required Provider option。需要max tokens而effective仍absent的adapter在preflight失败。
- 每个显式option都必须同时落在exact Model与adapter capability交集；unsupported、out-of-range或adapter-required absent稳定拒绝。success的`unsupportedFields`必须exact `[]`，不得返回“成功但忽略”。
- Tool definitions `0..128`；exact ref与name分别唯一；name沿既有regex；description UTF-8 `0..4096` bytes；canonical schema bytes `1..65536`；复算schema fingerprint并匹配frozen snapshot。
- `exact_tool`必须在bundle中按exact ref恰好命中一项；`required|auto|exact_tool`要求definitions非空；`none`要求`parallelToolCalls=false`；显式`parallelToolCalls=true`要求Model与adapter都支持。
- Tool bundle/schema/guard drift使用`MODEL_TOOL_DEFINITION_STALE`；choice关系错误使用`MODEL_TOOL_CHOICE_UNAVAILABLE`；option support/range/required absent使用`MODEL_OPTION_UNSUPPORTED`；malformed graph/bounds使用`MODEL_INPUT_INVALID`。

### 4.4 pure reducer与application控制顺序

1. 在第一个`await`前closed-copy public input，捕获signal identity与entry-aborted fact，验证Session/key/timeouts/budget/options/message/ref形状并计算command preimage。malformed失败直接reject `start`，Operation calls=0；aborted不是malformed，继续用于same-key replay判定。
2. 调ITEM-04 `prepareOrReplay`。idempotency conflict直接reject且后续0。`join_running|replay_terminal`立即返回existing handle，不重新resolve、bind、freeze、prepare adapter或dispatch。
3. `new`分支若entry已aborted，先经ITEM-04取消prepared Operation/Attempt并返回handle，所有preflight/Provider调用0；否则只使用source-mintedprepared Attempt，按固定顺序取得WO-008 resolution use、WO-009 resolved input、Tool frozen bundle。任一失败经ITEM-04 `failPrepared`终结Operation，Attempt仍prepared/cancelled且dispatch=0。
4. 调output-mode prepare；再按`input → Tool → structured mode → options → timeouts → budget`顺序preflight。P0 `failoverPolicyRef`必须absent；存在即`FAILOVER_NOT_ALLOWED`且dispatch=0。
5. 组装closed `CanonicalModelRequest`；调用exact adapter `prepare`一次。复验body `1..1048576` bytes、body digest、route/public headers与initial state；纯失败终结prepared Operation。
6. 调dispatch Port `prepare`一次，取得Credential/Policy/network guards和expiry；它不得触达Provider。若signal已abort或deadline不足，终结cancel/timeout，不写dispatch fence。
7. 构造preflight/guard/dispatch fingerprints；调用ITEM-04 `beginAttempt`一次，由其原子复验resolution/resource/Tool/credential/policy guards并写fence。CAS/guard loser Provider calls=0。
8. fence成功后恰好调用dispatch Port `execute`一次。`known_not_dispatched`可settle failed/cancelled；`unknown`必须mark unknown；只有`dispatched`消费frames。
9. wire frame只进exact adapter `consume`。application按顺序把正文交output sink，把safe projection交ITEM-04 journal；首个accepted content推进receiving。任何gap/reorder/parser/limit failure只产生一个terminal candidate。
10. exact adapter `finalize`后，output-mode完成验证，output sink publish exact resources；再以current revisions调用`settleAttempt`一次。Usage只作为provider terminal fact传递，ACT-013另行append immutable receipt。
11. 所有terminal候选经过pure first-winner reducer；CAS loser读取ITEM-04 current terminal并返回同handle。late frame、late timer、late cancel和late sink callback调用数可见但state/event/resource写入0。

只有步骤1的malformed input、步骤2的idempotency conflict可让`start`本身reject。new Operation建立后发生的所有preflight/dispatch/terminal失败都必须成为existing handle可查询的closed terminal/reconcile状态，不能既reject又留下无人可找的Operation。

### 4.5 两阶段dispatch consumer Port target

```ts
export interface ModelCallDispatchPort {
  prepare(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    resolution: ModelResolutionUseReceiptV1;
    request: ProviderWireRequest;
    requestBodyDigest: `sha256:${string}`;
    connectTimeoutMs: number;
    idleTimeoutMs: number;
    totalTimeoutMs: number;
  }>): Promise<ModelDispatchPreparationV1>;

  execute(input: Readonly<{
    attemptRef: ExactRef<"attempt">;
    preparation: ModelDispatchPreparationV1;
    request: ProviderWireRequest;
    signal?: AbortSignal;
  }>): Promise<ModelDispatchOpenResultV1>;
}

export interface ModelDispatchPreparationV1 {
  readonly schemaVersion: 1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly credentialUseTokenRef: string;
  readonly enforcementLeaseRef: string;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly expiresAtMs: number;
  readonly guardDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type ModelDispatchOpenResultV1 =
  | Readonly<{
      outcome: "known_not_dispatched";
      failure: ProviderFailure;
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      outcome: "dispatched";
      dispatchReceiptRef: string;
      dispatchReceiptDigest: `sha256:${string}`;
      frames: AsyncIterable<ProviderWireFrame>;
    }>
  | Readonly<{
      outcome: "unknown";
      reasonCode: string;
      causeRef?: string;
      receiptDigest?: `sha256:${string}`;
    }>;
```

`prepare`只形成opaque Host authorization facts；JS不得读取token内容或持久化可复用secret handle。`execute` invocation本身是外部副作用起点：Promise pending时进程退出、response loss或畸形outcome一律unknown。`known_not_dispatched.failure.dispatchKnown`必须false；`dispatched`后任何failure的`dispatchKnown`必须true；矛盾shape是Contract violation并进入reconcile。

### 4.6 output-mode seam与typed result

```ts
export interface ModelCallOutputModePort {
  prepare(input: Readonly<{
    structuredMode: StructuredMode;
    outputValidator?: ModelCallStartInput<unknown>["outputValidator"];
    adapterCapabilities: ProviderAdapterCapabilities;
    modelCapabilities: ModelCapabilities;
  }>): Promise<Readonly<{
    resolvedStructuredOutput?: ResolvedStructuredOutput;
    fingerprint: `sha256:${string}`;
  }>>;

  finalize<T>(input: Readonly<{
    modeFingerprint: `sha256:${string}`;
    providerResult: CanonicalModelResult;
    resultResourceRefs: readonly ExactRef<"result-resource">[];
  }>): Promise<T>;
}
```

最终public target必须区分：`structuredMode=none`且无validator时只返回closed `CanonicalModelResult` projection；typed `T`要求non-none mode、matching exact Contract ref/schema fingerprint和attached validator。`outputValidator`不能只是caller声称的fingerprint；attachment由ACT-011/Runtime composition复验。未验证对象永不作为`T` terminal value。

### 4.7 deadline、cancel与single-terminal

- timeouts closed范围沿CTR-004：connect `100..120000`、idle `100..300000`、total `100..1800000`，connect/idle均不大于total。
- accepted Clock在new Operation分支只取一个monotonic start/deadline basis；wall time、`Date.now()`、test sleep和caller clock不得参与裁决或fingerprint。
- Host负责connect/idle/total计时和abort真实transport；application负责把Host closed outcome映射到唯一terminal CAS。JS timer只能作为wake-up，不能凭自身声明network未dispatch。
- entry已aborted：closed input仍先进入ITEM-04 idempotency判定；existing running/terminal照常返回原handle，new则提交prepared cancel并返回handle，preflight/fence/Provider均为0。fence前后续abort同样cancel prepared；fence后abort必须等待Host outcome，不能把unknown改成cancelled。
- restart不恢复旧AbortSignal、timer或stream iterator。只读ITEM-04 durable Attempt：pre-fence允许caller同key重入，post-fence非terminal进入unknown/reconcile，terminal只local replay。

## 5. Contract

### 5.1 canonical preimages

所有可变段用4-byte unsigned big-endian `FRAME`；exact string为UTF-8，不normalize/trim；optional用single byte `0x00` absent、`0x01 || FRAME(value)` present；ExactRef使用CTR-ITEM-02-002唯一canonical bytes；SHA只用唯一kernel helper。

```text
requestedOptionsFingerprint = SHA256(
  UTF8("prologue-model-call-options-v1\0")
  || OPT(maxOutputTokens) || OPT(temperature) || OPT(topP)
  || OPT(stopSequenceCount + ordered framed strings)
  || OPT(seed) || OPT(toolChoice canonical bytes)
  || OPT(parallelToolCalls) || OPT(reasoningEffort)
)

toolDefinitionsFingerprint = SHA256(
  UTF8("prologue-model-call-tools-v1\0")
  || FRAME(base10DefinitionCount)
  || FRAME(toolRef) || FRAME(name) || FRAME(description) || FRAME(schemaFingerprint)
  || ... in caller/frozen order
)

commandFingerprint = SHA256(
  UTF8("prologue-model-call-command-v1\0")
  || FRAME(sessionRef) || FRAME(resolutionReceiptDigest)
  || FRAME(messageIntentFingerprint) || FRAME(toolDefinitionsFingerprint)
  || FRAME(structuredModeIntentFingerprint) || FRAME(requestedOptionsFingerprint)
  || FRAME(timeoutsFingerprint) || FRAME(budgetFingerprint)
  || OPTIONAL(failoverPolicyRef) || OPTIONAL(outputValidatorFingerprint)
)

guardSetDigest = SHA256(
  UTF8("prologue-model-call-guard-set-v1\0")
  || FRAME(resolutionGuardDigest) || FRAME(resourceBatchGuardDigest)
  || FRAME(toolGuardDigest) || FRAME(dispatchPreparationGuardDigest)
)

dispatchFingerprint = SHA256(
  UTF8("prologue-model-call-dispatch-v1\0")
  || FRAME(operationRef) || FRAME(attemptRef) || FRAME(commandFingerprint)
  || FRAME(preflightReceiptDigest) || FRAME(requestBodyDigest)
  || FRAME(guardSetDigest)
)

terminalFingerprint = SHA256(
  UTF8("prologue-model-call-terminal-v1\0")
  || FRAME(attemptRef) || FRAME(terminalKind)
  || FRAME(providerResultFingerprint-or-EMPTY)
  || FRAME(orderedResultResourceRefs)
  || FRAME(errorCode-or-EMPTY) || FRAME(causeRef-or-EMPTY)
)
```

`idempotencyKey`、signal、Clock reading、raw message/tool正文、Provider body、secret/token、owner原文不进入command preimage。正文只通过既有messages/schema/resource/body digest间接绑定。

### 5.2 error precedence与可观察结果

| 顺序 | trigger | stable result | Operation / Attempt / Provider |
|---:|---|---|---|
| 1 | malformed/extra/bounds/ref/signal shape | `MODEL_INPUT_INVALID` | 0 / 0 / 0；`start` reject |
| 2 | same key different command fingerprint | `IDEMPOTENCY_CONFLICT` | existing unchanged / 0 new / 0；`start` reject |
| 3 | same key running/terminal | existing handle join/replay | 0 new / 0 new / 0 new |
| 4 | stale resolution/attachment/model guard | `MODEL_REF_STALE`或accepted resolution code | prepared→failed / 0 dispatched / 0 |
| 5 | stale/missing/foreign resource binding | accepted WO-009 safe code | prepared→failed / 0 dispatched / 0 |
| 6 | stale Tool bundle/schema/use guard | `MODEL_TOOL_DEFINITION_STALE` | prepared→failed / 0 dispatched / 0 |
| 7 | Tool choice relation | `MODEL_TOOL_CHOICE_UNAVAILABLE` | prepared→failed / 0 dispatched / 0 |
| 8 | structured/output-mode unavailable | `MODEL_OPTION_UNSUPPORTED`或`OUTPUT_VALIDATION_FAILED` | prepared→failed / 0 dispatched / 0 |
| 9 | option capability/range/required absent | `MODEL_OPTION_UNSUPPORTED` | prepared→failed / 0 dispatched / 0 |
| 10 | budget deny/unknown fail-closed | accepted budget code | prepared→failed / 0 dispatched / 0 |
| 11 | Credential/Policy/network prepare deny | `REAUTH_REQUIRED|NETWORK_DENIED|NETWORK_ENFORCEMENT_UNAVAILABLE` | prepared→failed / 0 dispatched / 0 |
| 12 | guard/CAS/lease drift at fence | source stale/`LEASE_LOST` projection | prepared/failed / 0 dispatched / 0 |
| 13 | execute known-not-dispatched | mapped cancelled/timeout/provider code | running→terminal / fenced but known zero provider / 0 |
| 14 | execute pending loss/unknown/contract violation | `RECONCILIATION_REQUIRED` | reconcile / unknown / ≤1 possible |
| 15 | stream Provider failure | `MODEL_TIMEOUT|PROVIDER_ERROR|MODEL_CANCELLED` | terminal CAS / failed/cancelled / exactly1 |
| 16 | output validation after dispatched response | `OUTPUT_VALIDATION_FAILED` | failed；raw output只受控resource / failed / exactly1 |
| 17 | resource/journal/terminal commit outcome unknown | `RECONCILIATION_REQUIRED` | reconcile / unknown / exactly1；不重发 |

同一时刻多个错误只返回表中较早且已被durably observed的winner；不得为了返回更早code覆盖已提交terminal。public error只允许现有safe fields，message exact等于code，stack/raw cause/body/header/prompt/response/token/path不得出现。

### 5.3 Contract六要素

- **Input / output：** closed public start input→single ITEM-04 OperationHandle；internal preflight/dispatch/terminal values schema1。
- **Errors：** 只使用第5.2节stable codes；source unknown或shape contradiction fail closed为reconcile。
- **Mock：** scripted Operation/Event/Resource/Tool/dispatch/output-mode/Clock capabilities共用production domain；不声明真实Keychain/network/policy/durability。
- **Consumers：** direct App、ITEM-05 Function、ITEM-08 Agent、ITEM-11 Tokenizer/Context、ACT-015 diagnostics与四个迁移consumer。
- **Version：** call/options/receipt/preimage schema1；default、field bounds、error precedence、fence/terminal或dispatch outcome变化为breaking/security review。
- **Owner：** ITEM-03 only ModelCall orchestration/pure policy；ITEM-04/06/12/14 owner不变。

## 6. 行为与边界

### 6.1 idempotency、CAS与并发

- same key/same fingerprint并发时ITEM-04 linearize一个new winner，其余join；resolution/input/Tool/adapter/dispatch call count分别至多1。
- same key/different fingerprint无新Operation/Attempt/freeze/Provider；key不写event/error/log。
- different keys可并行且互不共享mutable adapter state/output sink/timer；每次adapter `prepare`获得fresh state。
- cancel vs finished、timeout vs Provider failure、resource publish vs terminal settle均由ITEM-04 expected revisions决定一个winner；ACT-010不得以JS boolean覆盖CAS。
- resolution/resource/Tool/dispatch guard在fence前改变：mutation先赢则dispatch=0；fence先赢则本Attempt继续使用冻结facts，后续调用只见new revision。
- same Provider frame不得消费两次；frame/event/sink sequence各自严格单调。journal conflict不能跳sequence重试成另一事实。
- explicit retry不属于本任务；old terminal不reopen。P1 failover不得修改本P0 loop加入隐藏Attempt。

### 6.2 crash、response loss与restart

| crash / loss point | restart truth | 允许动作 | 禁止动作 |
|---|---|---|---|
| closed validation前 | no durable write | caller重调 | 恢复caller object/signal |
| Operation prepare commit前 | no Operation或same-key winner | same key重入 | 猜Operation id |
| prepare commit response loss | ITEM-04 command truth | same key取得original handle | new key自动替代 |
| prepared、preflight/fence前 | prepared Attempt、Provider 0 | same key重算pure/bind facts | 使用旧in-memory lease |
| dispatch prepare response loss、fence前 | Provider effect 0；Host auth outcome可能unknown | source exact reconcile或fail prepared | 进入Provider execute |
| fence commit response loss | Attempt可能dispatched | ITEM-04 query；不能证明则unknown | 调execute“试试看” |
| fence后、execute outcome前 | ≤1 Provider effect可能发生 | mark unknown/reconcile | 第二execute |
| stream中断/进程崩溃 | dispatched/receiving，无terminal receipt | unknown/reconcile | 拼接新response或重发 |
| output publish response loss | Resource/manifest truth由ITEM-04决定 | exact query + terminal reconcile | 新建同正文第二resource猜结果 |
| terminal commit response loss | ITEM-04 terminal或unknown | local replay/query | Provider replay |
| terminal后restart | immutable Operation/Attempt/resource refs | local replay | re-resolve/revalidate/rebill |

### 6.3 security、privacy与limits

- raw message/tool/response/reasoning正文、wire bytes、authorization、cookie、endpoint、Credential token、Policy lease、owner、absolute path永不进入journal safe payload、public error或fixture。
- safe progress事件最多含exact refs、sequence、kind、UTF-8 byte count、cumulative count与domain-separated digest；正文通过BLOCK-08 accepted content path。
- canonical request metadata最大1MiB；wire body最大1MiB；single frame与adapter buffer沿CTR-001；output sink/ResultResource上限由ITEM-04/Policy更窄值决定，超限不truncate成功。
- Host request digest在Credential authorization、Policy enforcement、Attempt fence与execute四处exact相同；任一漂移零network或reconcile。
- script transport只能返回synthetic safe frames；测试不读取environment key、不监听端口、不访问DNS。

## 7. 验收

### 7.1 FX-ITEM-03-006 target schema

```ts
interface ModelCallRacesFixtureV1 {
  readonly schemaVersion: 1;
  readonly positiveCases: readonly Readonly<{
    caseId: string;
    path: "text-success" | "tool-success" | "local-replay" |
      "running-join" | "known-not-dispatched" | "provider-failure";
    expectedOperationCreates: 0 | 1;
    expectedAttemptFences: 0 | 1;
    expectedDispatchCalls: 0 | 1;
    expectedTerminal: "completed" | "failed" | "running";
  }>[];
  readonly negativeCases: readonly Readonly<{
    caseId: string;
    trigger: "input-invalid" | "idempotency-conflict" | "resolution-stale" |
      "resource-stale" | "tool-stale" | "tool-choice" | "option-unsupported" |
      "structured-unavailable" | "budget-denied" | "credential-denied" |
      "network-denied" | "guard-drift" | "wire-protocol" | "output-invalid" |
      "journal-conflict" | "resource-failure" | "late-frame" | "raw-leak";
    expectedCode: string;
    expectedFenceCalls: 0 | 1;
    expectedDispatchCalls: 0 | 1;
  }>[];
  readonly recoveryCases: readonly Readonly<{
    caseId: string;
    point: "prepare-response-loss" | "preflight-crash" | "dispatch-prepare-loss" |
      "fence-response-loss" | "execute-response-loss" | "stream-crash" |
      "sink-publish-loss" | "terminal-commit-loss";
    outcome: "same-key-resume" | "local-replay" | "reconciliation_required";
    expectedSecondDispatches: 0;
  }>[];
  readonly concurrencyCases: readonly Readonly<{
    caseId: string;
    race: "same-key-start" | "different-fingerprint" | "cancel-vs-finish" |
      "connect-timeout-vs-open" | "idle-timeout-vs-frame" |
      "total-timeout-vs-terminal" | "model-mutation-vs-fence" |
      "resource-purge-vs-fence" | "tool-delete-vs-fence" |
      "journal-append-vs-cancel";
    winner: "left" | "right";
    expectedTerminalWrites: 0 | 1;
    expectedDispatchCalls: 0 | 1;
  }>[];
}
```

fixture恰好6 positive、18 negative、8 recovery、20 concurrency（十类race各两个winner）；caseId全局唯一。每行写死call counts与terminal，expected digest由独立Node `crypto`离线计算，不调用production helper。

### 7.2 FX-ITEM-03-016 target schema

```ts
interface ModelCallOptionsFixtureV1 {
  readonly schemaVersion: 1;
  readonly positiveCases: readonly Readonly<{
    caseId: string;
    feature: "empty" | "temperature-min" | "temperature-max" | "top-p" |
      "stop" | "seed" | "tool-auto-default" | "tool-none-default" |
      "exact-tool" | "parallel" | "reasoning" | "budget-boundary";
    expectedRequestedDigest: `sha256:${string}`;
    expectedEffectiveDigest: `sha256:${string}`;
  }>[];
  readonly negativeCases: readonly Readonly<{
    caseId: string;
    trigger: "shape" | "extra" | "undefined" | "nonfinite" | "negative-zero" |
      "max-output-range" | "temperature-range" | "top-p-range" |
      "stop-count" | "stop-bytes" | "seed-range" | "adapter-unsupported" |
      "model-unsupported" | "required-max-absent" | "budget-exceeded" |
      "tool-count" | "tool-ref-duplicate" | "tool-name-duplicate" |
      "tool-name-invalid" | "tool-description-limit" | "schema-limit" |
      "schema-digest-drift" | "tool-guard-drift" | "exact-tool-absent" |
      "choice-with-empty" | "none-parallel" | "parallel-unsupported" |
      "reasoning-unsupported";
    expectedCode: "MODEL_INPUT_INVALID" | "MODEL_OPTION_UNSUPPORTED" |
      "MODEL_TOOL_DEFINITION_STALE" | "MODEL_TOOL_CHOICE_UNAVAILABLE";
    expectedFenceCalls: 0;
    expectedDispatchCalls: 0;
  }>[];
  readonly recoveryCases: readonly Readonly<{
    caseId: string;
    point: "preflight-response-loss" | "restart-same-source" |
      "restart-source-drift" | "receipt-tamper";
    expectedResult: "same-digest" | "stale" | "reconciliation_required";
  }>[];
  readonly concurrencyCases: readonly Readonly<{
    caseId: string;
    race: "caller-mutation" | "tool-update" | "capability-update";
    winner: "copy-or-freeze" | "mutation";
    expectedDispatchCalls: 0 | 1;
  }>[];
}
```

fixture恰好12 positive、28 negative、4 recovery、6 concurrency（三类race各两个winner）；caseId全局唯一。fixture不得含真实prompt/response、secret/token/header/endpoint/path、raw owner或Provider body。

### 7.3 focused matrix

| Case | 必须证明 |
|---|---|
| `CASE-01` | new/join/replay三分支call count exact；replay不触发任何下游 |
| `CASE-02` | same key异fingerprint conflict；same fingerprint并发只有一个fence/dispatch |
| `CASE-03` | resolution/resource/Tool guards逐个mutation，fence loser dispatch=0 |
| `CASE-04` | 每个option min/max/absent/explicit false/unsupported/required缺失语义 |
| `CASE-05` | Tool unique ref/name/schema/choice/parallel/default与preimage exact |
| `CASE-06` | adapter.prepare只在全部pure preflight后调用一次且body mutation在Host前被捕获 |
| `CASE-07` | dispatch prepare零Provider effect；execute只在durable fence后一次 |
| `CASE-08` | known-not-dispatched/dispatched/unknown三outcome及矛盾shape fail closed |
| `CASE-09` | started/content/usage/terminal顺序；正文不进入safe journal |
| `CASE-10` | cancel/connect/idle/total/Provider terminal两两race只有一个terminal winner |
| `CASE-11` | journal/resource/output validation failure保留真实Provider side-effect truth |
| `CASE-12` | 八个crash/response-loss窗口restart动作与second dispatch=0 |
| `CASE-13` | late frames/timers/cancel callbacks写入0，不污染下一Operation |
| `CASE-14` | Runtime/scripted同reducer/preimage/error/call counts；scripted无Host安全声明 |
| `CASE-15` | mutation kill删除任一guard/fence/body digest/terminal CAS/late-drop时suite失败 |
| `CASE-16` | source scan无Map/mutex/Date.now/fetch/network/repository/raw log/automatic retry |

### 7.4 exact文件边界与direct commands

#### 产品实现allowlist（十一项blocker关闭后才生效）

- `packages/sdk/src/model/application/call-model.ts` (`create_or_modify`)
- `packages/sdk/src/model/domain/model-call.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/model-call-races-v1.json` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/model-call-options-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-03/model-call.test.ts` (`create_or_modify`)
- `packages/sdk/test/item-03/model-call-options.test.ts` (`create_or_modify`)

永久deny：所有predecessor source/tests；ITEM-02/04/06/12/14/24/27/30；Rust/Tauri/ACL/Host；public/testing exports、API Report、examples、migration/consumer、其他fixture；adapter/provider parser；Operation/Event/Resource/Tool repository；第二ref/SHA/error/registry/ledger/journal/terminal latch；fetch/undici/http/net/DNS/environment secret/path/Date/random/automatic retry。缺seam即contract review，不扩大allowlist。

全部命令`cwd=/Users/yijunwang/code/prologue`、environment exact `CI=1`、`NO_COLOR=1`、expected exit0。

FX-006 Node closed-fixture gate，timeout 60s：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-call-races-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',6],['negativeCases',18],['recoveryCases',8],['concurrencyCases',20]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/authorization|bearer|secret|tokenValue|prompt|responseBody|rawOwner|endpoint|\\/Users\\//i.test(JSON.stringify(x)))process.exit(1);"]
```

FX-016 Node closed-fixture gate，timeout 60s：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-call-options-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',12],['negativeCases',28],['recoveryCases',4],['concurrencyCases',6]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/authorization|bearer|secret|tokenValue|prompt|responseBody|rawOwner|endpoint|\\/Users\\//i.test(JSON.stringify(x)))process.exit(1);"]
```

Vitest focused gate，timeout 180s：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/model-call.test.ts","packages/sdk/test/item-03/model-call-options.test.ts"]
```

ES2024 / NodeNext strict TypeScript gate，timeout 180s：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/model-call.ts","packages/sdk/src/model/application/call-model.ts","packages/sdk/test/item-03/model-call.test.ts","packages/sdk/test/item-03/model-call-options.test.ts"]
```

allowlist whitespace gate，timeout 60s：

```json
["git","diff","--check","--","packages/sdk/src/model/application/call-model.ts","packages/sdk/src/model/domain/model-call.ts","packages/sdk/test/fixtures/item-03/model-call-races-v1.json","packages/sdk/test/fixtures/item-03/model-call-options-v1.json","packages/sdk/test/item-03/model-call.test.ts","packages/sdk/test/item-03/model-call-options.test.ts"]
```

Plan接受后必须为五条命令分配focused validation IDs；aggregate ITEM-03 gate不能代替。

## 8. 失败与恢复

### 8.1 Definition of Done 与交接

只有同时满足以下条件才可关闭：

1. 第0节十一项blocker全部由唯一owner关闭；Item Contract/Behavior/Plan/README、本页和accepted source无签名、owner、preimage、error、state或argv漂移。
2. 六个allowlist文件是全部产品diff；denylist零修改，未新增dependency/export/Host command/registry/repository。
3. 第7.3节全部自动化通过；五个direct命令exit0；fixture counts、independent digests与mutation kills全部命中。
4. same-key new/join/replay/conflict逐分支call count exact；每个guard与dispatch fence的winner/loser都可重现。
5. dispatch三outcome、四timeout/cancel race、八个crash/response-loss窗口全部证明至多一次Provider execute与single terminal。
6. Provider正文/raw frame不进入journal/error/log；ResultResource与terminal窗口由ITEM-04唯一truth恢复。
7. Runtime/scripted parity覆盖state/preimage/error/call count；scripted测试不声称真实Credential、Policy、network或durability。
8. public typed result只有ACT-011 exact validator路径可产生；none路径closed result不能被phantom generic伪装。

若实现需要改变public/port Contract、owner、option default/bounds、preimage、error precedence、fence/terminal/stream/recovery状态机或allowlist，立即停止；报告exact symbol、失败case、唯一owner与最小修订，不在本WO修改相邻Item继续。

交接只包含scoped Git diff、五个命令结果和未决问题列表；不生成额外目录或旁路状态文件。

## 9. 开工顺序

1. ITEM-04关闭`BLOCK-01/02/08`，ITEM-06/14关闭`05`，ITEM-12/ACT-012关闭`07/10`。
2. ITEM-03按顺序关闭WO-008/009的`03/04` source blockers。
3. ITEM-03维护者上收`06/09/11`，同步Contract/Behavior/Plan与受影响的ACT-011/012/019输入。
4. Sol复审accepted source与第3～8节byte-equivalent，再把设计状态改为`ready`。
5. 等所有direct producer实现accepted后，执行状态才改为`ready`。
6. 执行者只改六个allowlist文件并运行五个direct命令；任何漂移按第8节停止。
