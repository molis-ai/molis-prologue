# WO-ITEM-03-018 技术任务书

> 本页已完成逐任务技术审计，但自动 failover 所需的同一 Operation 多 Attempt 原子推进、closed failure evidence、per-Attempt budget truth 与 ACT-010 integration seam 尚未形成 accepted fixed point。第 4～8 节是供唯一 source owner 上收的完整目标设计，不授权执行者先写产品代码、fixture、adapter 或局部 retry loop。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-018` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / failover policy schema target `1` / advance receipt schema target `1` |

## 0. 当前裁决与 exact blockers

**不可开始开发。** Failover policy 不是“catch 后换一个 model 再调一次”，也不是 Model fallback advice 的自动化版本。它只在 App 显式绑定 immutable policy、当前 Attempt 得到可验证且 closed 的 eligible terminal evidence、没有向 consumer 发布任何部分输出、下一 target 通过 fresh resolution 与全部 preflight、并且 chain/global budget 都能取得新 reservation 时，才允许同一个 logical ModelCall Operation 原子推进到一个新的 Attempt。

当前 `CTR-ITEM-04-002` 在 `settleAttempt(failed)` 时会同时把 Operation 置为 terminal failed；唯一 retry surface `retryAsNewOperation` 又创建新的 linked Operation。它没有“保留同一 Operation、终结当前 Attempt、CAS 创建下一 prepared Attempt”的命令。当前 `CTR-ITEM-03-004` 还把 `AUTH|RATE_LIMIT|INVALID_REQUEST|CONTENT_FILTER|UNAVAILABLE|TIMEOUT|PROTOCOL|UNKNOWN` 大量压成 `PROVIDER_ERROR` + caller-visible `retryEligible:boolean`，不足以授权 automatic failover。若直接实现当前三文件候选，`failover-policy.ts` 必然成为第二 Operation/Attempt owner并对 unknown/unsafe failure 重发，故本页保持 `incomplete / blocked`。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-018-01` | 直接前置 ACT-010、ACT-013、ACT-017均为 `incomplete / blocked`；其 Operation/terminal usage/budget source 未 accepted | ITEM-03 ACT-010/013/017与各自上游 | 先按各 WO 的 exact blocker 关闭真实 source；ACT-018只组合 accepted facade/Port，不写 shim、Map或 scripted production substitute |
| `BLOCK-03-018-02` | `CTR-ITEM-04-002` 的 `settleAttempt(failed)` 同时 terminalize Operation；`retryAsNewOperation` 创建新 Operation，没有同一 Operation 内多 Attempt 的 atomic advance | ITEM-04 Operation/Attempt state owner | 增加第 5.4 节 byte-equivalent internal command：一次 CAS 原子终结当前 Attempt、绑定 usage/failure/advance guard、追加唯一 next prepared Attempt并让 Operation保持running；显式 public retry仍走 CTR-ITEM-04-008 新 Operation |
| `BLOCK-03-018-03` | `BeginAttemptInput.attemptId` 由 caller 提交；自动推进若由ACT-018自造ID，会让两个并发driver各自创建不同Attempt | ITEM-04 identity/state owner | atomic advance由ITEM-04按`operationRef + nextOrdinal`确定性 mint attempt identity并返回；调用方不得提交next attempt id，same command replay返回同一 exact ref |
| `BLOCK-03-018-04` | current Attempt/Operation snapshot没有policy ref、target index、failure evidence digest、chain liability或advance receipt ref，restart后无法知道应停、推进或已推进 | ITEM-04 snapshot/codec owner | 以bounded exact refs/digests扩展Attempt chain projection，或提供byte-equivalent窄read Port；完整进度仍只在ITEM-04 truth，不建立failover progress repository |
| `BLOCK-03-018-05` | `FailoverEligibleCode` 的 `PROVIDER_ERROR` 聚合了auth/invalid/content-filter/protocol/unknown等hard-ineligible事实；`retryEligible:boolean` 可由adapter/caller误报 | ITEM-03 ACT-010 failure classifier + provider adapters只产low-level fact | 接受第 5.3 节 `FailoverFailureEvidenceV1`；eligibility只由ACT-010从Provider failure、dispatch conclusion、output publication、usage terminal truth构造，public/caller/provider boolean均无授权力 |
| `BLOCK-03-018-06` | current failure没有 exact `known_not_dispatched | dispatched_terminal | unknown`、published frame count、terminal fingerprint和usage binding；stream断开可被误判可重试 | ITEM-03 ACT-010 + ITEM-04 journal/terminal owner + ACT-012 Host inspect | accepted source证明dispatch conclusion与`outputPublication="none"`；unknown或任何published text/reasoning/tool/resource frame一律不推进，只reconcile/保留原失败 |
| `BLOCK-03-018-07` | ACT-010 P0明确不自动retry/failover，Plan又未给P1 integration Action；只写独立policy service不会有真实consumer，直接在service dispatch则成为第二orchestrator | ITEM-03 ACT-010/018 Plan owner | Plan把`call-model.ts`纳入本WO exact allowlist，或建立一个明确的同Item wiring Action；接受第3/4节单一循环，policy service只能freeze/get/pure decide，Provider/Operation调用仍由ACT-010拥有 |
| `BLOCK-03-018-08` | Plan候选只有application+fixture+test，没有closed domain schema或repository Port；Application direct Store会破坏分层 | ITEM-03 ACT-018 Plan/Contract | Plan增加`domain/failover-policy.ts`与`ports/failover-policy-repository.ts`，形成第3.5/6.4节六文件范围；repository是immutable policy唯一writer，不注册第二Admin resource |
| `BLOCK-03-018-09` | current `freeze`没有`policyId`或确定性identity规则，却要求返回ExactRef；`enabled=false`的immutable policy永远无法启用，`enabled=true`又与“default disabled”混淆 | ITEM-03 CTR-006 | 接受第5.1节：显式`policyId`、create-only revision1；移除stored `enabled`，未传`failoverPolicyRef`即default disabled，传exact ref才是每次调用的显式opt-in |
| `BLOCK-03-018-10` | ordered resolution receipts没有unique provider约束，也未说明freeze receipt是配置证据而非未来dispatch授权；stale credential/attachment/policy可被复用 | ITEM-03 CTR-003/006/ACT-008 | target至少2个、providerId两两不同、exact modelRef两两不同；每个Attempt前ACT-008按target exact modelRef fresh resolve并重验receipt tuple/credential/attachment/Policy/Host，任何漂移stop而非skip |
| `BLOCK-03-018-11` | `maxAttempts ∈ [1,8]`与multi-provider automatic failover不一致，且未绑定target count/initial Attempt计数 | ITEM-03 CTR-006 | `maxAttempts ∈ [2,min(8,targets.length)]`，包括initial Attempt；每个prepared target占一个ordinal，任何已记录pre-dispatch failure也占attempt，禁止隐藏skip |
| `BLOCK-03-018-12` | `totalBudget.maxDurationMs`没有计算、Clock epoch、sleep/backoff或crash语义；按actual elapsed退款会依赖未接受的scheduler/timer | ITEM-03 CTR-006/ACT-010；Clock仍归ITEM-02 | 接受第4.4节conservative declared liability：每个尝试保留该ModelCall `timeouts.totalMs`，无actual退款；总和超限不开始下一Attempt，不新增Clock/sleep owner |
| `BLOCK-03-018-13` | `REL-05`要求Retry-After/backoff，但current failover Contract未区分same-provider retry与different-provider switch | ITEM-03 CTR-006/ACT-010；future retry scheduler另有唯一owner | 本WO只允许unique-provider chain；`retryAfterMs`作为失败证据保留但不等待也不回到旧provider。same-provider retry/backoff不在本WO，未来必须有Clock/scheduler Contract与独立Action |
| `BLOCK-03-018-14` | total output/cost budget没有可信progress source；caller可把unknown当0或继承旧ACT-017 guard | ITEM-03 ACT-013/017 + ITEM-04 attempt chain | 每个新Attempt重新取得ACT-017 Runtime/Session reservation；chain reducer从terminal-bound usage与full reservation liability重建，unknown消费full known reservation，旧guard不可继承，无法读取时stop/reconcile |
| `BLOCK-03-018-15` | next target compatibility可能因Tool/structured/resource/options/credential/Policy变化；stored receipt不能证明使用时仍兼容 | ITEM-03 ACT-008/010/011，ITEM-05/06/12 source owners | 每一target fresh resolution后完整重跑与initial相同的closed preflight及Host enforcement；不能按provider/model名guess、降级structured/tool或重用旧lease |
| `BLOCK-03-018-16` | current API/Contract没有canonical policy/target/failure/progress/advance preimage、codec bounds、safe copy/freeze或repository corruption行为 | ITEM-03 CTR-006/domain/repository | 上收第5.1～5.6节closed schemas、length-prefixed SHA-256 preimages、stored decimal cost codec、detached deep freeze与stable errors |
| `BLOCK-03-018-17` | immutable policy的production persistence owner未指定；使用ITEM-06 Admin会引入未登记resource kind，使用Map不能restart | ITEM-03 ACT-018 repository adapter；Atomic primitive仍归ITEM-02 | 复用accepted `AtomicStorePort`做单row append-once/get与Store原生idempotency/CAS；不增加Admin registration/list/update/delete。adapter行为须由本WO六文件内窄factory或Plan指定的accepted owner交付 |
| `BLOCK-03-018-18` | `FAILOVER_EXHAUSTED/NOT_ALLOWED`没有区分ineligible、target stale、chain budget、policy storage、reconcile，也没有precedence/safe context | ITEM-03 CTR-006 | 接受第5.7节closed codes与precedence；原Provider failure只保留safe code/cause ref，不泄露headers/body/credential/path |
| `BLOCK-03-018-19` | `FX-ITEM-03-009`只有一句目标；没有independent digest、eligible/ineligible、partial output、response loss、CAS race或call-count oracle | ITEM-03 ACT-018 Plan | 接受第7节exact 80-case fixture、six-file allowlist与四条direct Node/Vitest/ES2024 gates；aggregate VAL-ITEM-03-008不能替代focused oracle |
| `BLOCK-03-018-20` | P1 public export归ACT-020且未accepted；ACT-018不能偷偷改P0 facade或让consumer deep import | ITEM-03 ACT-020/ITEM-01 facade owner | ACT-018只交付internal composition和未来public source types；ACT-020 accepted后才从`@prologue/sdk`明确P1子路径导出，P0 digest保持不变 |

解锁顺序：先关闭`01/05/06/14/15`的terminal与authorization truth；再由ITEM-04关闭`02～04`；然后上收`07～13/16～18`的scope、schema、repository、integration与duration semantics；最后补`19/20`的focused gate与public consumer。二十项全部进入accepted source fixed point前，设计状态不得改为`ready`，也不得创建本WO产品文件。

## 1. 功能与目标

### 1.1 用户结果

本任务交付 P1 **显式配置、disabled-by-default、不同 Provider 的有序 automatic failover**：

- App先冻结一个由2～8个exact Model resolution配置证据组成的immutable chain，再在某次ModelCall中显式传`failoverPolicyRef`；没有ref时永不自动切换。
- initial resolution必须与policy第0项byte-consistent；driver不随机挑选、不搜索latest、不按品牌猜测，也不改变App给出的顺序。
- 只有closed eligible failure、definite dispatch conclusion、零published output和足够chain/global budget同时成立，才推进下一target。
- 每个target对应同一logical Operation中的独立Attempt；每次dispatch有新的resolution receipt、credential/policy/Host guard、budget reservation、dispatch fence和usage truth。
- failed Attempt、safe error、usage和resolution证据永久保留；consumer只看到一条连续Operation，不把两个Provider的stream拼成一个伪成功。
- response loss、restart、并发driver和CAS race均返回原advance/terminal truth；unknown不自动重发。

覆盖需求：`M-10`、`M-10b`、`GAP-03`、`REL-05`、`SEC-01`、`SEC-04`、`REL-01`、`REL-04`、`REL-06`；消费行为：`BEH-ITEM-03-008`、`BEH-ITEM-03-010`。P1不成为M2/M8 P0完成前置。

### 1.2 明确非目标

- 不实现same-provider retry、Retry-After sleep、exponential backoff、jitter、hedging、parallel/racing requests或speculative dispatch。
- 不实现explicit fallback advice/confirmation；它仍由ACT-016/CTR-008创建新Operation的人工确认路径拥有。
- 不修改Provider raw protocol、endpoint、credential、Policy、Host network或sandbox；只消费它们的accepted typed receipts。
- 不创建第二Operation/Attempt/Event/Usage/ResultResource/Agent budget owner，不在failover service里dispatch、settle或append journal。
- 不在partial stream后自动换Provider，不把两个Attempt文本/Tool call/structured output拼接，不隐藏failed Attempt。
- 不按latest/name/purpose重新解析target，不跳过stale/disabled/mismatched target，不silent downgrade capability或Tool/structured mode。
- 不提供policy update/delete/list/enable toggle，不做UI、toast、settings view DTO、telemetry trend或billing。
- 不使用`Date.now`、timer、random、JS mutex、process-local Map、background worker或startup auto-replay弥补durability。

## 2. 必要背景与系统边界

### 2.1 Failover、retry与fallback的差异

| 机制 | 触发/授权 | Operation/Attempt结果 | 本任务关系 |
|---|---|---|---|
| explicit retry | consumer在terminal Operation后显式提交 | CTR-ITEM-04-008创建new Operation，`retryOf`指向旧Operation | 不修改 |
| fallback advice | consumer请求候选并显式确认 | ACT-016只给receipt；之后仍由explicit retry创建new Operation | 不调用、不自动确认 |
| automatic failover | ModelCall启动时显式绑定immutable chain，eligible failure后按policy推进 | same Operation，failed Attempt保留，atomic append next Attempt | 本任务唯一范围 |
| same-provider backoff | Retry-After/deadline/scheduler明确允许时重新尝试相同route | future Contract决定 | 本任务禁止 |

“same Operation”表示App的一次logical ModelCall intent没有改变；“new Attempt”表示每次可能计费/有外部effect的Provider调用都有独立fence和receipt。它不允许用旧Attempt继续写事件，也不允许覆盖旧terminal evidence。

### 2.2 Nexus/Adeptify reshape裁决

- 保留：显式Provider顺序、可配置eligible failure、总attempt/budget上限、failed evidence可观察、App可决定是否启用。
- 收紧：Nexus/Adeptify中内存catch-and-switch或粗`retryable`不能授权Prologue；必须有durable ITEM-04 advance、fresh resolution与Host/policy/budget gates。
- 收紧：部分stream失败不拼接；unknown dispatch/result不自动切换；跨restart不靠内存index恢复。
- 排除：Nexus model picker、toast、settings toggle、产品默认链、view-model/repository、provider品牌heuristic与文案。App只消费P1 public snapshot/event。

### 2.3 唯一owner矩阵

| 事实/副作用 | 唯一owner | ACT-018权限 |
|---|---|---|
| immutable failover policy config | ITEM-03 ACT-018 | append-once/get，唯一writer |
| Model exact resolution/attachment/credential readiness | ITEM-03 ACT-008 | 每target fresh消费；不缓存/修改 |
| ModelCall canonical request/preflight/Provider orchestration | ITEM-03 ACT-010 | 在其单一循环中调用pure decision；policy service不dispatch |
| Provider low-level failure/dispatch receipt | adapter/ACT-012 Host boundary | 只消费closed source；不接受raw frame |
| Operation/Attempt identity/state/CAS/advance | ITEM-04 | 调用窄command/read Port；不写repository |
| canonical event与published-output truth | ITEM-04 event journal | 只读bounded publication proof；不append替代事件 |
| terminal usage/cost truth | ITEM-03 ACT-013 | exact read；不重算/覆盖receipt |
| Runtime/Session budget reservation/accounting | ITEM-03 ACT-017 | 每Attempt新reserve/settle；不继承guard |
| Agent Run budget/control | ITEM-08 | 若ACT-010处于Run context则由其现有composition处理；ACT-018不读写 |
| Policy/network/sandbox enforcement | ITEM-12/ITEM-02 Host | 每Attempt新guard/lease；不直接联网 |
| explicit retry/new Operation | ITEM-04 CTR-008 + consumer | ACT-018不调用 |

### 2.4 source pins

执行只接受下列真实producer的accepted path/export/version/digest；相似接口、聊天说明、设计草案或test double不构成source：

| Source | 必须提供的accepted fact |
|---|---|
| WO-ITEM-02-003 / CTR-ITEM-02-003 | owner-bound AtomicStore单row append/CAS/idempotency与SHA/ExactRef primitive |
| WO-ITEM-03-008 / CTR-ITEM-03-003 | fresh exact resolution、credential/attachment/freeze/use truth与resolution receipt digest |
| WO-ITEM-03-010/011/012 | single ModelCall orchestrator、closed preflight、two-phase Host dispatch/inspect、publication truth |
| WO-ITEM-03-013 / CTR-ITEM-03-005 | terminal-bound immutable usage/cost receipt与unknown codec |
| WO-ITEM-03-017 / CTR-ITEM-03-009 | per-Attempt Runtime/Session reserve/settle/release/reconcile guard |
| accepted ITEM-04 amendment | same-Operation fail-current-and-prepare-next atomic command、read projection、CAS/replay/recovery |
| ITEM-05/06/12 relevant accepted guards | structured/Tool/resource compatibility、attachment use、Policy/Host enforcement |
| ACT-020 / ITEM-01（后置） | additive P1 public export；不改变本WO内部owner |

任一pin缺失或漂移，执行必须在首个产品写入前返回`precondition_failed`；禁止用optional callback、`as unknown as`、Map、旧resolution或public error boolean补齐。

## 3. 架构位置与调用链

### 3.1 freeze/get

```text
App → runtime.modelFailoverPolicies.freeze/get（ACT-020后才public）
→ FailoverPolicyService
→ pure closed validation + canonical preimages
→ FailoverPolicyRepository.appendOnce/get
→ owner-bound AtomicStore single immutable row
→ detached/deep-frozen FailoverPolicySnapshotV1
```

absence of `ModelCallStartInput.failoverPolicyRef`
→ automatic failover disabled
→ policy repository calls = 0

### 3.2 ModelCall start与initial binding

```text
ACT-010 ModelCall single orchestrator
→ ITEM-04 prepare/join/replay existing Operation
→ existing dispatch/terminal/advance truth short-circuit
→ policy ref absent: existing P0 single-Attempt path
→ policy ref present:
   → FailoverPolicyService.get(exact ref)
   → bind initial resolution to target[0] exact tuple
   → bind policy digest + total budgets into Operation input fingerprint
   → enter one sequential target loop
```

`policyRef`、policy fingerprint、initial target receipt digest和chain budget必须进入ModelCall intent preimage。same idempotency key换policy/target/budget时在读取live state或dispatch前即`IDEMPOTENCY_CONFLICT`。

### 3.3 每个target的唯一调用链

```text
ACT-010 reads ITEM-04 exact current Attempt/advance truth
→ FailoverPolicyService.evaluateTarget（pure；no I/O）
→ ACT-008 fresh resolve exact target.modelRef
→ exact compare providerId/adapterRef/descriptor/model/capability tuple
→ ACT-010 reruns canonical messages/Tool/resource/structured/options preflight
→ ACT-017 reserve fresh Runtime/Session maximum for this Attempt
→ existing Agent Run budget gate（仅当调用链已有；owner ITEM-08）
→ Credential use + ITEM-12 Policy/network enforcement + Host prepare
→ ITEM-04 beginAttempt with exact policy/target/budget/guard fingerprint
→ ACT-012 Host execute
→ ITEM-04 journal/event/terminal owner
→ ACT-013 immutable usage + ACT-017 settlement
```

任何preflight/guard失败都不调用Provider。它是否可成为eligible `known_not_dispatched` failure，必须先由ITEM-04持久化为当前prepared Attempt的closed terminal evidence；不能只在JS catch后增加local index。

### 3.4 eligible failure后的advance

```text
ACT-010 obtains FailoverFailureEvidenceV1 from accepted terminal truth
→ FailoverPolicyService.decideAdvance（pure）
   ├─ stop_ineligible / stop_output_published / stop_budget / exhausted
   ├─ reconciliation_required
   └─ advance(targetIndex + 1, exact guard/preimage)
→ ITEM-04 failAttemptAndPrepareNext（single atomic CAS）
   → terminalize current Attempt failed
   → bind usage/failure/advance receipt
   → append exactly one next prepared Attempt
   → keep same Operation running
→ replay response loss returns same next Attempt
→ loop from fresh resolution; never execute from stored receipt
```

只有ITEM-04 command改变Operation/Attempt。`decideAdvance`只返回closed proposal；ACT-018 repository只保存policy，不保存current index、last failure、reservation或Operation副本。

### 3.5 模块职责与目标范围

Plan关闭`BLOCK-03-018-07/08/19`后，本WO目标allowlist恰好六个文件：

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `packages/sdk/src/model/domain/failover-policy.ts` | closed schemas/validators、pure eligibility/progress/advance reducer、preimages、safe errors/codec | I/O、Provider、Operation mutation、Clock/timer |
| `packages/sdk/src/model/ports/failover-policy-repository.ts` | owner-bound immutable append-once/get Port与accepted AtomicStore adapter factory seam | list/update/delete、Admin registry、runtime progress |
| `packages/sdk/src/model/application/failover-policy.ts` | freeze/get与pure decision façade固定编排 | direct Store、Provider、Attempt/Event/Usage write |
| `packages/sdk/src/model/application/call-model.ts` | 在既有single orchestrator中接入policy get/decision、fresh per-target guards和ITEM-04 advance | 第二call loop、P0 public export、raw Provider heuristic |
| `packages/sdk/test/fixtures/item-03/failover-policy-v1.json` | closed literal policy/failure/schedule/preimage/final-state oracle | dynamic production expected、真实secret/provider body |
| `packages/sdk/test/item-03/failover-policy.test.ts` | focused contract/behavior/integration/restart/race/static mutation-kill | production substitute、fake Host durability/security claim |

本WO不写Rust。若accepted same-Operation transaction或Host inspect需要Rust/SQLite/Tauri改动，先由ITEM-04/02创建独立上游WO；不得扩大本WO到Cargo/ACL/manifest。

## 4. 技术逻辑

### 4.1 policy identity、validation与immutability

1. `policyId`为`1..64` UTF-8 bytes且匹配`^[a-z0-9]+(?:[._-][a-z0-9]+)*$`；durable row id exact=`model-failover-policy:<policyId>`，public ref exact `{kind:"failover-policy",id:policyId,revision:1}`。
2. create-only：row不存在时expected revision0→revision1；存在时same key+same fingerprint返回原snapshot，same key+different fingerprint=`IDEMPOTENCY_CONFLICT`，new key=`FAILOVER_POLICY_ALREADY_EXISTS`。无update/delete/list。
3. targets count `2..8`；每项保存一份detached/frozen `ModelResolutionReceipt`配置证据。`modelRef`和`providerId`分别两两唯一，确保真正multi-provider chain；同provider不同model也拒绝。
4. target receipt必须是schema1 exact-resolution source，禁止`source="purpose_binding"`；provider/adapter/model/capability/descriptor/receipt digest全部重算/验证。policy不会随purpose binding改变。
5. eligible failure codes按第5.1节enum rank canonical sort、无重复且至少1项；caller顺序不表达优先级。
6. `maxAttempts`包含initial Attempt，范围`2..min(8,targets.length)`；targets可多于maxAttempts，但超出上限永不访问。
7. total budget要求`maxDurationLiabilityMs`；output/cost可选。duration正整数`100..14400000`；output integer`1..2147483647`；cost domain bigint `1..9223372036854775807`，stored/fixture为无前导0十进制string。
8. 返回fresh recursively frozen value，不保留caller alias；输入必须是exact plain own-data graph，拒绝extra/symbol/inherited/accessor/class/proxy/coercion/explicit undefined、negative zero、NaN/Infinity。

### 4.2 initial binding与fresh target resolution

- policy target[0]与ModelCall `input.resolution`必须在`modelRef/providerId/credentialRef/adapterRef/adapterDescriptorDigest/providerModelName/modelFingerprint/capabilityFingerprint/receiptDigest`上byte-consistent，否则在Operation/Provider副作用前`FAILOVER_NOT_ALLOWED`。
- 第1..N target每次进入时只从stored target取exact `modelRef`和expected tuple，调用ACT-008 fresh exact resolve；不得用stored credential/attachment作为authorization。
- fresh receipt必须与stored target在provider、adapter semantic version、descriptor/model/capability fingerprint一致。credential revision可否变化必须由ACT-008 accepted Contract裁决；本目标默认要求exact `credentialRef`，否则`FAILOVER_TARGET_STALE`并stop，不能skip。
- fresh resolution之后重跑initial Attempt相同的Tool definitions、structured output、resource media、options、token window、Policy、credential use、attachment use和Host network guards。任一失败在dispatch前记录closed failed Attempt；不做silent downgrade。
- target index只能是ITEM-04 attempt chain持久化的下一ordinal，不能由caller传、不能从process-local counter恢复。

### 4.3 closed eligibility算法

固定顺序：

1. exact读取当前Operation/Attempt/terminal/usage/publication evidence并校验owner、revision、policy/target/fingerprint relation。
2. `dispatchConclusion="unknown"`、Attempt state unknown、terminal/usage缺失或evidence drift：`reconciliation_required`，不评估eligible list。
3. `outputPublication="some"`：保留原failure并`stop_output_published`；任何text/reasoning/tool_call/tool_result/resource/structured prefix都算some，usage-only safe metadata不算consumer output。
4. cancellation、user abort、Policy/network deny、安全拒绝、auth、invalid request、content filter、protocol/schema/validation error、Tool failure、budget deny、contract mismatch均hard-ineligible；policy列表不能覆盖。
5. closed source code属于policy enabled list且dispatch conclusion为`known_not_dispatched`或`dispatched_terminal`，才进入budget/next-target判断。Provider的`retryEligible`仅作为diagnostic fact，不参与授权。
6. `PROVIDER_TIMEOUT`只有Host/Provider terminal receipt能证明definite terminal时才可`dispatched_terminal`；普通timeout after dispatch且无terminal receipt是unknown。
7. exhausted/max-attempt/target-stale/chain budget/global budget任一失败都stop；不退回previous provider，不遍历跳过target。

### 4.4 attempt/total budget

Chain budget与ACT-017 Runtime/Session budget是两个不同scope的约束交集；两者都必须allow：

- `attemptsUsed`取ITEM-04已存在Attempt数量，包含initial、pre-dispatch terminal和dispatched terminal；next ordinal使其超过`maxAttempts`即`FAILOVER_EXHAUSTED`。
- `durationLiabilityMs`对每个已开始target固定增加ModelCall `timeouts.totalMs`，无论实际快慢、cancel或known terminal均不退款。开始next前检查`previous + totalMs <= maxDurationLiabilityMs`。本WO不读Clock、不sleep。
- output liability：known terminal usage按accepted actual output tokens；unknown或未settled按该Attempt原始max output reservation全额；不能证明max reservation时reconcile。开始next前加它自己的trusted maximum，超限stop。
- cost liability：known terminal cost按ACT-013 integer micros；unknown按ACT-017原始known maximum全额；price/maximum未知且policy配置cost cap时fail closed。禁止float、汇率、current price或0替代unknown。
- 每个next Attempt必须新调用ACT-017 reserve；old reservation/guard与old Host/credential lease均不可继承。若chain允许但global budget deny，Provider call0且不自动尝试后续target。
- prepared target发生pre-dispatch failure时duration liability仍全额、output/cost不增加Provider liability；但Attempt count增加，避免无限跳过坏配置。
- progress只由ITEM-04 attempt chain + bound ACT-013/017 exact receipts重建并生成digest；不另存mutable total，不依赖last-write-wins。

### 4.5 atomic advance、idempotency与CAS

- advance identity由`operationRef,currentAttemptRef,currentAttemptRevision,policyRef,policyFingerprint,currentTargetIndex,nextTargetIndex,failureEvidenceDigest,progressDigest`构成；ITEM-04接受expected Operation/Attempt revisions与opaque idempotency key。
- 单一linearization同时：核对current Attempt仍是latest、终结它为failed、绑定safe error/usage/failure digest、append一个next prepared Attempt、保存advance receipt ref/digest、Operation revision+1且state仍running。
- same key/same command fingerprint无论response loss/restart返回byte-equal advance receipt与same next Attempt；different fingerprint先于live read返回`IDEMPOTENCY_CONFLICT`。
- 两个driver对同一revision/next index并发：exact一个winner；loser读取accepted winner后若command一致按replay返回，否则revision conflict/reconcile，不创建第二Attempt。
- advance CAS成功后crash在fresh resolve/preflight前，restart只继续该prepared Attempt；不得再append。
- failover决策或repository response loss从repository/ITEM-04 exact inspect恢复；没有background auto replay，只有same ModelCall invocation/recovery显式继续。
- final success使用ACT-010/ITEM-04既有settle；ineligible/exhausted/budget-stop用accepted final-failure command一次terminalize Operation。ACT-018不自行更新snapshot。

### 4.6 crash/restart windows

| Window | Durable truth | restart/replay result |
|---|---|---|
| policy append前 | none | same key可重试；不同key仍可create |
| policy append后response loss | immutable row revision1 | same key返回原snapshot；不重复row |
| decision前 | failed/current Attempt truth | 重算同一closed decision；I/O side effect0 |
| advance CAS前 | current Attempt仍latest | same command可重试；Provider next call0 |
| advance CAS后response loss | current failed + next prepared同事务 | inspect返回same advance/Attempt；不append第二个 |
| next budget reserve后、beginAttempt前 | new reservation + prepared Attempt | definite no-dispatch proof才release；否则reserved/reconcile |
| beginAttempt fence后、Host execute前 | dispatched fence | 沿ACT-010/012 inspect；不得fresh advance/execute第二次 |
| Host execute后结果unknown | Attempt unknown/reconciliation | no failover；budget full liability保留 |
| terminal failure durable、usage未闭合 | failure but missing required usage truth | no advance；补ACT-013/17 settlement或reconcile |
| advance后fresh target stale | prepared next Attempt | durable terminalize target-stale；Operation stop，不skip |
| final success后response loss | terminal Operation | replay terminal；policy/repository/Provider call0 |

### 4.7 安全与隐私

- policy只保存safe resolution metadata；不得保存secret bytes、authorization header、endpoint URL、prompt/response、Provider body、raw error/stack/path、Host token、attachment callback或budget owner raw assertion。
- public error/event最多包含policy ref、operation/attempt ref、target index、safe closed code、causeRef、recoveryCode；ordered targets完整列表只在authorized policy get返回，不进错误/log/event。
- foreign owner policy exact ref与absent同形`FAILOVER_POLICY_NOT_FOUND`；不泄露revision/provider/target count。
- stored/caller resolution不是network authorization。每Attempt都重新经过Credential Host、Policy、sandbox/network和attachment use；failover不能扩大能力。
- unknown、corrupt、unsupported schema、digest mismatch、publication proof missing全部fail closed；default disabled不能被adapter/provider/Agent自行开启。

## 5. Contract

### 5.1 public/domain closed schema target

```ts
export type FailoverEligibleFailureCodeV1 =
  | "PROVIDER_RATE_LIMITED"
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_TIMEOUT"
  | "CREDENTIAL_UNAVAILABLE"
  | "MODEL_AVAILABILITY_UNAVAILABLE";

export interface FailoverPolicyTargetV1 {
  readonly resolution: ModelResolutionReceipt;
}

export interface FailoverChainBudgetV1 {
  readonly maxOutputTokens?: number;
  readonly maxCostMicros?: bigint;
  readonly maxDurationLiabilityMs: number;
}

export interface FailoverPolicyFreezeInputV1 {
  readonly policyId: string;
  readonly targets: readonly FailoverPolicyTargetV1[];
  readonly eligibleFailureCodes: readonly FailoverEligibleFailureCodeV1[];
  readonly maxAttempts: number;
  readonly totalBudget: FailoverChainBudgetV1;
  readonly idempotencyKey: string;
}

export interface FailoverPolicySnapshotV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"failover-policy">;
  readonly targets: readonly FailoverPolicyTargetV1[];
  readonly eligibleFailureCodes: readonly FailoverEligibleFailureCodeV1[];
  readonly maxAttempts: number;
  readonly totalBudget: FailoverChainBudgetV1;
  readonly policyFingerprint: `sha256:${string}`;
}

export interface FailoverPolicyApiV1 {
  freeze(input: FailoverPolicyFreezeInputV1): Promise<FailoverPolicySnapshotV1>;
  get(ref: ExactRef<"failover-policy">): Promise<FailoverPolicySnapshotV1>;
}
```

Stored schema把`maxCostMicros`编码成canonical unsigned decimal string；domain/public保持bigint。`enabled`不存在：没有`failoverPolicyRef`就是disabled；有ref是该ModelCall的显式授权。policy snapshot不含created/updated time，避免引入Clock；immutable revision固定1。

### 5.2 repository Port与factory target

```ts
export interface FailoverPolicyRepositoryV1 {
  appendOnce(input: Readonly<{
    snapshot: FailoverPolicySnapshotV1;
    commandFingerprint: `sha256:${string}`;
    idempotencyKey: string;
  }>): Promise<FailoverPolicySnapshotV1>;
  get(ref: ExactRef<"failover-policy">): Promise<FailoverPolicySnapshotV1>;
}

export declare function createFailoverPolicyRepository(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  store: AtomicStorePort;
}>): FailoverPolicyRepositoryV1;

export declare function createFailoverPolicyService(input: Readonly<{
  repository: FailoverPolicyRepositoryV1;
}>): FailoverPolicyApiV1 & FailoverDecisionPortV1;
```

factory注入verified Runtime identity并封装owner；application/domain看不到Store。repository只拥有codec=`prologue.model.failover-policy@1`的single immutable row，无index/list/update/delete/active toggle。Atomic response invalid、owner/ref/revision/codec round-trip/digest relation漂移均`FAILOVER_POLICY_CORRUPT`或`RECONCILIATION_REQUIRED`，不自动overwrite/reset。

### 5.3 failure evidence、progress与decision

```ts
export type FailoverDispatchConclusionV1 =
  | "known_not_dispatched"
  | "dispatched_terminal"
  | "unknown";

export interface FailoverFailureEvidenceV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly policyRef: ExactRef<"failover-policy">;
  readonly targetIndex: number;
  readonly code: FailoverEligibleFailureCodeV1 | FailoverHardIneligibleCodeV1;
  readonly dispatchConclusion: FailoverDispatchConclusionV1;
  readonly outputPublication: "none" | "some" | "unknown";
  readonly terminalFingerprint: `sha256:${string}`;
  readonly usageBindingDigest: `sha256:${string}`;
  readonly retryAfterMs?: number;
  readonly causeRef?: string;
  readonly evidenceDigest: `sha256:${string}`;
}

export type FailoverHardIneligibleCodeV1 =
  | "AUTHENTICATION_FAILED"
  | "INVALID_REQUEST"
  | "CONTENT_FILTERED"
  | "PROTOCOL_ERROR"
  | "OUTPUT_VALIDATION_FAILED"
  | "TOOL_FAILURE"
  | "POLICY_DENIED"
  | "NETWORK_DENIED"
  | "BUDGET_DENIED"
  | "MODEL_CANCELLED"
  | "CONTRACT_MISMATCH"
  | "PROVIDER_UNKNOWN";

export interface FailoverChainProgressV1 {
  readonly attemptsUsed: number;
  readonly outputTokensLiability: number | null;
  readonly costMicrosLiability: bigint | null;
  readonly durationLiabilityMs: number;
  readonly attemptEvidenceDigest: `sha256:${string}`;
  readonly progressDigest: `sha256:${string}`;
}

export type FailoverDecisionV1 =
  | Readonly<{ kind: "advance"; nextTargetIndex: number; guard: FailoverAdvanceGuardV1 }>
  | Readonly<{ kind: "stop_ineligible"; terminalCode: string }>
  | Readonly<{ kind: "stop_output_published"; terminalCode: string }>
  | Readonly<{ kind: "stop_budget"; dimension: "attempts" | "output_tokens" | "cost_micros" | "duration" }>
  | Readonly<{ kind: "exhausted"; lastTargetIndex: number }>
  | Readonly<{ kind: "reconciliation_required"; reasonCode: string }>;

export interface FailoverDecisionPortV1 {
  decideAdvance(input: Readonly<{
    policy: FailoverPolicySnapshotV1;
    failure: FailoverFailureEvidenceV1;
    progress: FailoverChainProgressV1;
    nextAttemptMaximum: Readonly<{
      maxOutputTokens: number;
      maxCostMicros: bigint | null;
      durationLiabilityMs: number;
      maximumDigest: `sha256:${string}`;
    }>;
  }>): FailoverDecisionV1;
}
```

`decideAdvance`纯同步、non-throwing并返回fresh frozen union。`retryAfterMs`范围`0..86400000`且只保留证据；不影响不同Provider推进时间。`outputTokensLiability/costMicrosLiability=null`表示unknown，不等于0；相应policy dimension配置时必须stop/reconcile。

### 5.4 ITEM-04 source amendment target

以下是唯一owner必须上收的byte-equivalent能力，不授权本WO修改ITEM-04：

```ts
export interface FailoverAdvanceGuardV1 {
  readonly schemaVersion: 1;
  readonly policyRef: ExactRef<"failover-policy">;
  readonly policyFingerprint: `sha256:${string}`;
  readonly currentTargetIndex: number;
  readonly nextTargetIndex: number;
  readonly failureEvidenceDigest: `sha256:${string}`;
  readonly chainProgressDigest: `sha256:${string}`;
  readonly nextTargetResolutionDigest: `sha256:${string}`;
  readonly nextAttemptMaximumDigest: `sha256:${string}`;
  readonly guardDigest: `sha256:${string}`;
}

export interface FailAttemptAndPrepareNextInputV1 {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedOperationRevision: number;
  readonly currentAttemptRef: ExactRef<"attempt">;
  readonly expectedAttemptRevision: number;
  readonly failure: FailoverFailureEvidenceV1;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly advanceGuard: FailoverAdvanceGuardV1;
  readonly idempotencyKey: string;
}

export interface FailoverAdvanceReceiptV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly failedAttemptRef: ExactRef<"attempt">;
  readonly nextAttemptRef: ExactRef<"attempt">;
  readonly nextOrdinal: number;
  readonly advanceGuardDigest: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export interface OperationFailoverCommandPortV1 {
  failAttemptAndPrepareNext(
    input: FailAttemptAndPrepareNextInputV1,
  ): Promise<FailoverAdvanceReceiptV1>;
}
```

ITEM-04必须拒绝non-latest Attempt、index/ordinal不连续、policy/operation intent不匹配、已terminal/unknown/current published output、usage binding漂移、stale revisions或重复不同command。next Attempt ID只由ITEM-04 mint；receipt可由ACT-010消费但不能作为第二writer capability外泄。

### 5.5 canonical preimages

所有digest使用accepted SHA-256；每个字段先按closed codec编码，再以unsigned 32-bit big-endian byte length `FRAME(x)=len(x)||x`拼接。string为UTF-8；ExactRef使用ITEM-02 accepted canonical bytes；integer使用canonical unsigned decimal ASCII；optional使用一字节`0x00` absent或`0x01||FRAME(value)` present；array先写count再按冻结顺序FRAME元素。禁止`JSON.stringify`、locale sort、object key iteration或raw bigint直接持久化。

```text
policy-content-v1 =
  "prologue-failover-policy-content-v1\0"
  || FRAME(policyId)
  || FRAME(targetCount || each target-resolution-config-v1)
  || FRAME(eligibleCount || enum-rank-sorted codes)
  || FRAME(maxAttempts)
  || FRAME(optional maxOutputTokens)
  || FRAME(optional maxCostMicros decimal)
  || FRAME(maxDurationLiabilityMs)

target-resolution-config-v1 =
  "prologue-failover-target-v1\0"
  || FRAME(modelRef) || FRAME(providerId) || FRAME(credentialRef)
  || FRAME(adapterRef) || FRAME(adapterDescriptorDigest)
  || FRAME(providerModelName) || FRAME(modelFingerprint)
  || FRAME(capabilityFingerprint) || FRAME(receiptDigest)

failure-evidence-v1 =
  "prologue-failover-failure-v1\0"
  || FRAME(operationRef) || FRAME(attemptRef) || FRAME(policyRef)
  || FRAME(targetIndex) || FRAME(code) || FRAME(dispatchConclusion)
  || FRAME(outputPublication) || FRAME(terminalFingerprint)
  || FRAME(usageBindingDigest) || FRAME(optional retryAfterMs)
  || FRAME(optional causeRef)

chain-progress-v1 =
  "prologue-failover-progress-v1\0"
  || FRAME(attemptsUsed) || FRAME(optional output liability)
  || FRAME(optional cost liability decimal) || FRAME(duration liability)
  || FRAME(attemptEvidenceDigest)

advance-guard-v1 =
  "prologue-failover-advance-guard-v1\0"
  || FRAME(policyRef) || FRAME(policyFingerprint)
  || FRAME(currentTargetIndex) || FRAME(nextTargetIndex)
  || FRAME(failureEvidenceDigest) || FRAME(chainProgressDigest)
  || FRAME(nextTargetResolutionDigest) || FRAME(nextAttemptMaximumDigest)
```

`policyFingerprint=sha256(policy-content-v1)`；freeze command fingerprint再绑定owner namespace digest、policy ref和policy fingerprint，但raw idempotency key不进入业务content digest。fixture literal hex/digest由独立Node crypto oracle校验，production helper不得生成expected。

### 5.6 ModelCall/Attempt preimage binding

- ModelCall intent fingerprint新增present/absent tag；present时绑定exact policy ref、policy fingerprint、target[0] receipt digest、maxAttempts和total budget digest。
- 每个Attempt dispatch fingerprint绑定Operation ref、Attempt ordinal、fresh resolution receipt digest、policy ref/fingerprint、target index、advance guard digest（initial用fixed initial-binding digest）、ACT-017 reservation guard、credential/attachment/Policy/Host guard和canonical request/options/tool/structured fingerprint。
- failure evidence必须绑定该Attempt terminal fingerprint、usage binding与publication proof；跨Attempt/Operation/Session/owner复用为source mismatch。
- max chain progress是从ordered Attempt refs及其bound receipts重建；snapshot只保留bounded refs/digests/count，不放无界正文。

### 5.7 stable errors与precedence

```ts
export type FailoverPolicyErrorCodeV1 =
  | "FAILOVER_POLICY_INVALID"
  | "FAILOVER_POLICY_ALREADY_EXISTS"
  | "FAILOVER_POLICY_NOT_FOUND"
  | "FAILOVER_POLICY_UNAVAILABLE"
  | "FAILOVER_POLICY_CORRUPT"
  | "FAILOVER_NOT_ALLOWED"
  | "FAILOVER_SOURCE_INELIGIBLE"
  | "FAILOVER_TARGET_STALE"
  | "FAILOVER_BUDGET_EXHAUSTED"
  | "FAILOVER_EXHAUSTED"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED";
```

固定优先级：

1. ACT-010先查existing Operation/Attempt/terminal/advance fence；存在则replay/recover，policy/resolve/budget/Provider新调用0。
2. closed input/ref/shape/bounds/deep-copy；malformed=`FAILOVER_POLICY_INVALID`。
3. Runtime owner与exact Session/Operation relation；foreign policy与absent同形not-found。
4. idempotency ledger：same key/different fingerprint先于live row/state conflict。
5. policy row codec/ref/revision/content digest；corrupt/reconcile fail closed。
6. initial binding或current Attempt/policy/target/ordinal relation。
7. dispatch conclusion/terminal/usage/publication evidence；unknown先于eligibility与budget。
8. hard-ineligible/output-published。
9. maxAttempts/next target存在性。
10. chain known exceeded、unknown configured dimension、ACT-017/Agent budget deny。
11. fresh resolution/compatibility/credential/Policy/Host target guard。
12. repository/Port unavailable safe mapping。

Public safe context allowlist：`policyRef?`、`operationRef?`、`attemptRef?`、`targetIndex?`、`dimension?`、`causeRef?`、`recoveryCode?`。禁止raw idempotency key、owner subject、credential、endpoint/header/body、prompt/response、absolute path、stack、provider raw error与full target list。

### 5.8 Contract六要素

| Surface | Input | Output | Stable errors | Mock/test double | Consumer/version |
|---|---|---|---|---|---|
| `freeze` | closed policy id/targets/codes/attempt+total budgets/key | immutable revision1 snapshot | invalid/already-exists/idempotency/unavailable/corrupt/reconcile | Atomic scripted append + production reducer/codec | App via ACT-020；policy schema1 |
| `get` | exact ref；owner implicit | detached bounded snapshot | not-found/unavailable/corrupt | same codec | ACT-010/App；schema1 |
| `decideAdvance` internal | accepted policy/failure/progress/next maximum | closed pure decision | non-throwing union；malformed maps caller boundary invalid/reconcile | literal reducer oracle | ACT-010/Function/Agent composition；decision1 |
| ITEM-04 atomic advance | exact current revisions/failure/usage/guard/key | same Operation + failed current + one next Attempt receipt | source/revision/idempotency/invalid-transition/reconcile | crashable transaction driver，不声称production durability | ACT-010；advance1 |
| ModelCall integration | initial resolution + optional exact policy ref + existing call input | same public Operation handle/event stream | current ModelCall errors + failover errors | scripted providers/Host/budget/Operation | direct/Function/Agent；P1 additive |

Breaking：改变default-disabled、unique-provider order、eligible/hard-ineligible classification、same-Operation attempt semantics、partial-output rule、budget liability、preimage/codec、error precedence或repository ownership。Additive：新hard-ineligible diagnostic code、safe optional metadata或全新policy schema（需version negotiation）。Mock共享production reducer/codec/state machine，但不声称Host security、network at-most-once、cross-process transaction或crash durability。

## 6. 行为与边界

### 6.1 positive/boundary matrix

| Case | Input/schedule | Exact result |
|---|---|---|
| freeze/get | two unique exact providers、revision0 | immutable ref revision1；same key replaybyte-equal |
| no policy ref | normal call | repository/decision/advance call0；existingP0 path |
| initial exact binding | input resolution == target0 | policy digest进入Operation intent；target0开始 |
| rate limited before output | dispatched terminal + code enabled | current Attempt failed；atomic next Attempt；fresh provider1 resolution |
| unavailable pre-dispatch | known_not_dispatched、zero output | prepared Attempt durable failed并advance；Provider execute0 for failed target |
| exact attempts boundary | next ordinal == maxAttempts | last allowed target可dispatch；再失败后exhausted，无额外Attempt |
| exact duration boundary | previous + next totalMs == cap | allow；大1ms stop |
| exact output/cost boundary | liabilities + next maximum == cap | allow；大1 unit stop |
| successful second target | target0 failed，target1 completes | oneOperation/twoAttempts；old failure+usage保留；single final success |
| same-key advance response loss | commit成功response丢失 | replay same advance/nextAttempt；next count不增 |

### 6.2 negative/security matrix

| Case | Exact result/call counts |
|---|---|
| one target、duplicate model/provider、purpose receipt、bad bounds/extra field | policy invalid；repository append0 |
| stored enabled false/true legacy field | extra field invalid；无implicit toggle |
| foreign/missing policy | same-shape not-found；target metadata leak0 |
| initial target mismatch | failover not allowed；Operation/Provider mutation0或accepted validation-failure path |
| auth/invalid/content-filter/protocol/validation/cancel | source ineligible；advance0 |
| adapter says retryEligible=true for hard code | ignored；advance0 |
| unknown dispatch/result | reconciliation；new reserve/Attempt/Provider0 |
| any published text/reasoning/tool/resource prefix | stop original failure；advance0；不得splice |
| stale target credential/adapter/model/capability | target stale；不skip到later target；Provider0 |
| policy cost cap + unknown price/maximum | budget exhausted/reconcile；next Provider0 |
| global ACT-017 deny | no beginAttempt/Provider；不尝试later target |
| forged policy/failure/progress/advance digest | corrupt/source mismatch；mutation/Provider0 |
| raw secret/header/body/path in source error | safe projection match0；只causeRef |

### 6.3 recovery/concurrency matrix

| Case | Exact oracle |
|---|---|
| policy append response loss | same key returns same ref/digest；row count1 |
| two freeze same policy/different keys | one create；loser already-exists；nooverwrite |
| two advance same revision | one next Attempt；loser replay/conflict；attempt count +1 only |
| advance vs final settle | one CAS winner；never running Operation with two terminals |
| cancel vs advance | one winner；cancel winner means Provider next0 |
| budget reserve vs advance crash | recovery uses exact no-dispatch proof；unknown reservation not released |
| restart after advance | reads next prepared Attempt/index；does not re-fail old or append new |
| restart after begin fence | inspect Host/Attempt；does not resolve/reserve/execute anew |
| failure durable/usage missing | advance0 until usage truth accepted；unknown→reconcile |
| final success response loss | replay terminal；policy/advance/Provider new calls0 |
| stale target appears after advance | same prepared Attempt terminal target-stale；no hidden skip |
| concurrent unrelated Operations | independent chains；repository policy readonly；no shared mutable index |

### 6.4 exact write allowlist/denylist

执行只允许修改第3.5节六个文件，且必须先由Plan接受同一清单：

```text
packages/sdk/src/model/domain/failover-policy.ts
packages/sdk/src/model/ports/failover-policy-repository.ts
packages/sdk/src/model/application/failover-policy.ts
packages/sdk/src/model/application/call-model.ts
packages/sdk/test/fixtures/item-03/failover-policy-v1.json
packages/sdk/test/item-03/failover-policy.test.ts
```

Exact deny：其他ITEM-03 source/test/fixture、ITEM-02/04/05/06/08/11/12 source、P0/P1 barrels/public/testing facade/API Report（ACT-020后置）、Rust/Cargo/Tauri/ACL/manifest、requirements/architecture/SSOT/其他Item docs、package/lockfile、Adeptify/CodePilot/Nexus runtime path、artifact/evidence目录。

Import/static deny：`@adeptify/*`、Nexus product module、consumer deep import、`node:crypto`/WebCrypto production、application/domain direct AtomicStore、`Date.now`/performance clock/random/timer/sleep/env/process、`fetch`/direct network、durable `Map|Set|mutex`、`Record<string, unknown>`、`any`/double-cast、raw SQL/path/header/body、public/provider `retryEligible`作为授权、`retryAsNewOperation`、partial stream concatenate、Admin registration、second Operation/Attempt/Event/Usage writer。

发现需要修改上游Contract/Behavior/Plan、ITEM-04/12/02 source、ACT-013/017或public facade时立即停止并返回`contract_review_required`；不能扩大allowlist。

## 7. 验收

### 7.1 `FX-ITEM-03-009` exact closed fixture

路径固定`packages/sdk/test/fixtures/item-03/failover-policy-v1.json`；root `additionalProperties:false`，字段恰好：

```text
schemaVersion=1
preimageVectors
freezeCases
bindingCases
eligibilityCases
progressionCases
budgetCases
recoveryCases
concurrencyCases
invalidCases
```

恰好80 cases：

- 10 `preimageVectors`：minimal/full policy、target、failure known-not-dispatched/dispatched-terminal、progress known/unknown、advance guard、stored cost codec、ModelCall policy binding；每项literal canonical hex + SHA-256。
- 8 `freezeCases`：create/get、same-key replay、A→B→A conflict、duplicate policy different key、unique providers、detached/frozen、owner isolation、corrupt row。
- 6 `bindingCases`：no ref、initial exact、each of model/provider/adapter/credential/capability/receipt drift按组合case闭合。
- 14 `eligibilityCases`：五个eligible正向、auth、invalid、content filter、protocol、output validation、cancel、policy deny、provider unknown、adapter boolean不能override。
- 12 `progressionCases`：target0→1→success、three targets、maxAttempts、last exhausted、known-not-dispatched、published text/tool/resource、target stale、fresh preflight deny、same-key replay、final original failure。
- 8 `budgetCases`：attempt/output/cost/duration exact boundary与over、unknown output、unknown cost、ACT-017 deny。
- 8 `recoveryCases`：policy append loss、advance before/after CAS loss、reserve-before-fence、fence-before-execute、execute unknown、usage missing、final response loss。
- 6 `concurrencyCases`：freeze/freeze、advance/advance、advance/final settle、advance/cancel、reserve/advance、two independent Operations。
- 8 `invalidCases`：closed shape/id、duplicate target/provider/code、attempt relation、decimal/overflow、forged digest, foreign owner, unsafe error projection。

每case closed字段 exact为`caseId,category,initialState,input,schedule,expectedResult,expectedFinalState,expectedCalls`；`expectedCalls`字段恰好：

```text
policyAppend,policyGet,operationInspect,modelResolve,preflight,
usageRead,usageBudgetReserve,agentBudgetReserve,operationAdvance,
beginAttempt,providerPrepare,providerExecute,operationSettle,
operationMarkUnknown
```

fixture仅用synthetic owner/ref/provider/model/cause；无secret、credential value、endpoint/header/body、prompt/response/path或真实价格。schedule显式列每个Port outcome和线性化点，不依赖wall clock。

独立oracle：test先用test-only minimal framing/Node crypto复算fixture literal hex/digest，再调用production schema/reducer/service；expected result/final state/calls不能由production helper、snapshot update mode、动态filter、`expect.anything()`或删case生成。Mock/runtime共享domain reducer/codec；scripted Operation/Host只证明call order与closed states，不声称production transaction/network安全。

### 7.2 assertion groups

- `ASSERT-01` closed validation/bounds/deep copy/freeze/extra-field deny。
- `ASSERT-02` append-once identity、owner isolation、idempotency A→B→A与codec corruption。
- `ASSERT-03` literal preimage/digest/decimal round-trip parity。
- `ASSERT-04` default-disabled、initial exact binding与P0 path零policy call。
- `ASSERT-05` unique-provider ordered targets、fresh exact resolution与no-skip stale behavior。
- `ASSERT-06` hard-ineligible优先、adapter boolean无授权力、unknown reconcile。
- `ASSERT-07` zero published output prerequisite与no-stream-splice。
- `ASSERT-08` same Operation / distinct Attempt / old evidence retention。
- `ASSERT-09` per-Attempt new budget/credential/Policy/Host guards且无inherit。
- `ASSERT-10` attempts/output/cost/duration liability exact boundary与unknown fail closed。
- `ASSERT-11` atomic advance CAS/idempotency/concurrency one-winner。
- `ASSERT-12` crash/response-loss/restart exact recovery与Provider at-most-once boundary。
- `ASSERT-13` final success/ineligible/exhausted/stale terminal semantics。
- `ASSERT-14` safe bounded errors/events/logs无secret/body/path/target list。
- `ASSERT-15` runtime/scripted reducer parity且Host-only claims exact excluded。
- `ASSERT-16` exact file/import/symbol deny与direct argv zero drift。

### 7.3 direct validation argv

全部`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`；不得用shell glob、package script别名、aggregate validation或生成式snapshot替代。

#### `VAL-WO-03-018-001` fixture count + independent digest oracle（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';import crypto from 'node:crypto';const p='packages/sdk/test/fixtures/item-03/failover-policy-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const ks=['schemaVersion','preimageVectors','freezeCases','bindingCases','eligibilityCases','progressionCases','budgetCases','recoveryCases','concurrencyCases','invalidCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(ks)||x.schemaVersion!==1)throw new Error('root');const gs=[['preimageVectors',10],['freezeCases',8],['bindingCases',6],['eligibilityCases',14],['progressionCases',12],['budgetCases',8],['recoveryCases',8],['concurrencyCases',6],['invalidCases',8]];let n=0;for(const [k,c] of gs){if(!Array.isArray(x[k])||x[k].length!==c)throw new Error(k);n+=c;}if(n!==80)throw new Error('count');for(const v of x.preimageVectors){if(typeof v.canonicalHex!=='string'||!/^([0-9a-f]{2})+$/.test(v.canonicalHex))throw new Error(v.caseId);const d='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.canonicalHex,'hex')).digest('hex');if(d!==v.expectedDigest)throw new Error(v.caseId);}"]
```

#### `VAL-WO-03-018-002` focused Vitest（timeout 240s）

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/failover-policy.test.ts"]
```

#### `VAL-WO-03-018-003` ES2024 / NodeNext strict exact surface（timeout 180s）

```json
["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/failover-policy.ts","packages/sdk/src/model/ports/failover-policy-repository.ts","packages/sdk/src/model/application/failover-policy.ts","packages/sdk/src/model/application/call-model.ts","packages/sdk/test/item-03/failover-policy.test.ts"]
```

#### `VAL-WO-03-018-004` exact import/symbol deny（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const src=['packages/sdk/src/model/domain/failover-policy.ts','packages/sdk/src/model/ports/failover-policy-repository.ts','packages/sdk/src/model/application/failover-policy.ts','packages/sdk/src/model/application/call-model.ts'];const deny=['@adeptify/','Nexus','Record<string, unknown>',': any',' as any','as unknown as','Date.now','Math.random','setTimeout','setInterval','node:crypto','fetch(','new Map','new Set','retryAsNewOperation','retryEligible === true'];for(const f of src){const s=fs.readFileSync(f,'utf8');for(const q of deny)if(s.includes(q))throw new Error(f+':'+q);}const d=fs.readFileSync(src[0],'utf8');for(const q of ['AtomicStorePort','OperationCommandPort','ProviderAdapter'])if(d.includes(q))throw new Error('domain:'+q);const a=fs.readFileSync(src[2],'utf8');for(const q of ['AtomicStorePort','.commit(','provider.execute','beginAttempt('])if(a.includes(q))throw new Error('application-owner:'+q);"]
```

当前没有配置可直接运行且限定六文件的lint命令，本WO不新增依赖。实现阶段还须跑P1 aggregate `VAL-ITEM-03-008`，但它不能替代以上四条direct gate。Rust gate不适用；一旦需要Rust，先返回source/owner gap。

### 7.4 Definition of Done / handoff

- [ ] `DOD-01` 二十项blocker全部由唯一source owner accepted，真实path/version/SHA pins与本页byte-consistent。
- [ ] `DOD-02` ITEM-03 Plan/Contract/Behavior上收closed schema、六文件scope、duration liability、error/preimage与ACT-010 integration；无第二orchestrator。
- [ ] `DOD-03` ITEM-04 accepted same-Operation atomic advance/identity/read projection；explicit retry仍new Operation且无semantic drift。
- [ ] `DOD-04` 六个且仅六个allowlist文件修改；无upstream/public/Rust/artifact/evidence变更。
- [ ] `DOD-05` 80-case fixture count/schema/literal digests与independent oracle精确；不由production生成expected。
- [ ] `DOD-06` default disabled、explicit ordered unique-provider chain、fresh target resolution与完整preflight全部通过。
- [ ] `DOD-07` closed eligibility、unknown/partial-output fail closed、hard deny不可被policy/adapter boolean覆盖。
- [ ] `DOD-08` each target=new Attempt/new guards/new budget；old failure/usage/resolution evidence保留且single Operation terminal唯一。
- [ ] `DOD-09` attempt/output/cost/duration budget exact boundary、unknown full liability与global deny无后续dispatch。
- [ ] `DOD-10` CAS/response-loss/restart/cancel/final-settle races均one winner、无duplicate Attempt/Provider call。
- [ ] `DOD-11` public/event/error/log projectionbounded且无secret/header/body/path/raw target list；Mock不冒充Host guarantee。
- [ ] `DOD-12` 四条direct argv与`VAL-ITEM-03-008` exit0；无删case、cast、dynamic expected、timer或retry loop制造通过。
- [ ] `DOD-13` handoff只包含source pin表、六文件diff、80-case/16 assertion coverage、direct gate results、accepted production repository/ITEM-04 adapter identity与unresolved=`[]`；不创建证据目录。

任一项失败，execution保持blocked；不能以policy unit test通过代替真实same-Operation/Host/budget/recovery证明。

## 8. 失败与恢复

### 8.1 implementation failure

- source Contract漂移、ITEM-04 transaction/ACT-010 seam/ACT-013/017 truth缺失：停止，产品写入0，返回exact owner + minimal amendment；不写local shim或第二state machine。
- 实现/fixture/test失败：六文件作为单一交付边界回退本WO patch；不保留半个integration、删fixture case、放宽eligible或扩大allowlist。
- policy row未知newer schema、codec/digest/owner relation异常时fail closed/isolate；不得自动migration/reset/overwrite。migration需独立Item/Action。

### 8.2 runtime recovery invariant

1. 永远先读existing Operation/Attempt/terminal/advance/dispatch truth；存在时不新resolve/reserve/append/execute。
2. unknown dispatch/result、missing publication/usage proof或corrupt relation只进入reconciliation，不automatic failover。
3. advance未commit可用same key重试；commit后response loss返回same next Attempt，不能mint另一个。
4. budget reserve只在definite no-dispatch proof后release；否则full liability保留。
5. any consumer output已发布就终止自动链；已发布prefix与old Attempt evidence永久保留，不由next Provider续写。
6. target stale/guard deny/budget deny不skip到later target；App可在terminal后走explicit retry/fallback新Operation。
7. final success/failure一旦durable，replay只返回terminal；policy/Provider calls all0。

### 8.3 handoff到后续Action/consumer

- ACT-020只导出accepted P1 `FailoverPolicyApiV1`、snapshot/input/error与ModelCall optional policy ref；不导出repository、decision/advance Port、raw failure/Operation writer。
- Function/Agent只经ModelCall facade使用policy，不持有Provider/Attempt capability；Agent Run budget/control仍归ITEM-08。
- ACT-016 fallback advice仍是显式、无dispatch、new Operation路径；不得复用ACT-018作为silent confirmation。
- ACT-021 usage query只读ACT-013 receipt，不重建/修改chain budget progress。
- ITEM-24可投影safe failed Attempt/target index，但不能改变eligibility、advance或canonical event。

## 9. 开工顺序

1. **保持blocked并修source truth：** 先关闭ACT-010/013/017与publication/Host/fresh-resolution前置；产品文件写入0。
2. **冻结ITEM-04唯一advance：** 接受第5.4节同一Operation atomic command、identity、snapshot/read、CAS/replay/crash semantics；explicit retry保持原Contract。
3. **上收ITEM-03设计：** Sol XHigh同步第3～6节到Plan/Contract/Behavior，修正三文件→六文件、policy identity/default-disabled、failure codes、duration liability与ACT-010 integration。
4. **复核fixed point：** 二十项设计gap全关后可改`ready / blocked`；真实producer/adapter accepted后才可`ready / ready`。
5. **Luna Max执行：** 严格顺序`domain → repository Port/adapter → application policy → call-model integration → fixture → test`；不得先用fixture倒推Contract。
6. **direct验收：** 依次运行`VAL-WO-03-018-001～004`及aggregate `VAL-ITEM-03-008`；任一失败不扩大scope。
7. **Sol复审：** 核对source pins、unique owner、eligibility/partial-output、fresh guards、budget liability、CAS/crash、安全和Mock claims，再交主Session按真实证明关闭Action。
