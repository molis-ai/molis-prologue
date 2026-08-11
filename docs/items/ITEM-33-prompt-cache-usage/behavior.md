# ITEM-33 Prompt Cache / Usage 归一 Behavior

> 本页冻结 provider-neutral target behavior。External owner seams 尚未形成 current done source，因此行为完整不等于可开工；各 WO 仍按 blocker 保持 `incomplete / blocked`。

## 1. Preference、capability 与 control disposition

| ID | 场景 | 必须行为 / oracle |
|---|---|---|
| `BEH-ITEM-33-001` | preference omitted / disabled | 等价 `mode=disabled`；立即产 `not_requested` control；cache-specific capability/Policy/Context/prefix/breakpoint 调用数=0；不造 fake digest；ITEM-03 base Model Call 继续 |
| `BEH-ITEM-33-002` | best-effort / required + explicit-only control supported + dual Policy allowed | ITEM-03 current-Attempt invocation proof（绑定ITEM-06 current attachment receipt/use lease）、exact ITEM-11 Operation-scoped context receipt、serialized-prefix/one-breakpoint receipt、ITEM-12 base-egress+`explicit_prefix_only` cache-control decisions 与 owner-bound adapter capability projection 组合成 attempt-bound applied control；fence 前再次验证 current proof |
| `BEH-ITEM-33-003` | control/application-mode/retention/breakpoint unavailable | best-effort 产 explicit `best_effort_not_applied` + exact closed reason，base call可继续且 public receipt保留请求；Provider仅automatic/combined mode按`breakpoint_unavailable`；required → ITEM-03 `MODEL_OPTION_UNSUPPORTED`、dispatch=0；module/slot/core Usage unavailable则两者均 `CAPABILITY_UNAVAILABLE`，不 silent disable |
| `BEH-ITEM-33-004` | cache-control denied vs base egress denied | cache control denied但base egress明确allow且uncontrolled caching risk acceptable：best-effort=`control_not_authorized`继续，required沿ITEM-12 accepted code失败；base egress/hard deny或auto-cache unacceptable：两种mode均沿ITEM-12 code失败，network=0，不用no-control绕过 |
| `BEH-ITEM-33-005` | applied control 但 Provider miss/unknown | Model Call 可成功；applied 只保证 `explicit_prefix_only` control精确应用，不保证hit/write/retention/费用；automatic placement不得冒充exact-one applied，miss/unknown不得升级为call failure |
| `BEH-ITEM-33-006` | V1 breakpoint / application mode | 只接受 ITEM-03 serializer 产出的 `single_serialized_prefix/ordinal=1` receipt与descriptor声明的`explicit_prefix_only`；native protocol若要求routing hint，只能由adapter从stable prefix semantics+exact model/adapter namespace派生；caller key/index/offset、多 breakpoint、automatic walk-back/combined作为applied、raw bytes一律invalid |
| `BEH-ITEM-33-007` | capability two axes | control 与 observation 独立；control unsupported + observation supported 合法；descriptor absent 等价 control unsupported/observation unreported；不得按 name 猜 |
| `BEH-ITEM-33-008` | not requested / best-effort-not-applied but Provider reports cache | ITEM-03 可产对应 closed observation；ITEM-33 保留 reported usage，同时 public disposition精确为not_requested或best_effort_not_applied(reason)；observation不得反推control已应用 |

## 2. Owner receipts、binding、dispatch 与 retry

| ID | 场景 | 必须行为 / oracle |
|---|---|---|
| `BEH-ITEM-33-009` | Context facts | ITEM-11 receipt 提供Operation-scoped content/system-tooling/compaction semantic fingerprints并携带session relation；ITEM-03 current-Attempt serialized-prefix receipt用exact context ref/digest证明本次选择；ITEM-33不读正文，ITEM-11不决定serialized prefix |
| `BEH-ITEM-33-010` | Serialized prefix / attachment | ITEM-03 receipt 唯一拥有 canonical messages/tools/serialization、one-breakpoint与Provider invocation projection；ITEM-06唯一registry拥有attachment receipt/use lease。ITEM-33只组合两位owner的current proof，不新建`provider-attachment` ref/registry，不重新serialize |
| `BEH-ITEM-33-011` | Attempt proof drift before dispatch fence | per-Attempt owner proof/descriptor/policy/use lease变化 → internal stale/fail-closed；重读 current receipts 后可为**同一未 dispatch Attempt**重算；malformed/corrupt不能降为best-effort not-applied；network=0 |
| `BEH-ITEM-33-012` | drift after dispatch fence | frozen Attempt/control 不回写；late observation 按该 Attempt binding 校验；drift 只使 future Attempt 用 current receipts |
| `BEH-ITEM-33-013` | explicit retry / failover | terminal replay 无 new Attempt/network；显式 retry/failover 必须 new Attempt、fresh resolution/policy/context/prefix/capability/control；required failure 默认不自动 failover |
| `BEH-ITEM-33-014` | dispatch outcome unknown | Attempt 进入 ITEM-03/04 unknown/reconciliation_required；cache hit/miss 可能性不能证明结果；不自动重发、switch、warm 或 settle terminal usage |
| `BEH-ITEM-33-015` | wrong Attempt/adapter/version/use lease | capability/control/observation/present-or-absent usage任一invocation或Attempt proof mismatch都不能attach；返回safe internal stale/diagnostic，process-local lease不持久化/不公开，base owner state不被ITEM-33改写；same semantic不覆盖proof检查 |

## 3. Usage normalization 与 public projection

| ID | 场景 | 必须行为 / oracle |
|---|---|---|
| `BEH-ITEM-33-016` | reported zero | closed observation 明确 `reported,value=0` 时 internal/public 仍 reported zero；不得改 unknown/miss |
| `BEH-ITEM-33-017` | absent / partial | read/write/outcome/retention 逐字段 unknown；reported 字段保留；missing 不补 0/false/miss/provider_default |
| `BEH-ITEM-33-018` | stream delta/cumulative/final | ITEM-03 exact adapter boundary 按 protocol 合并/去重，只产至多一个 final closed observation；并在该边界按`inclusive_subset|disjoint_additive`产canonical base input total，不能重复加或低报；ITEM-33 normalizer无跨call accumulator |
| `BEH-ITEM-33-019` | malformed cache-only subfield | ITEM-03 adapter 映射为 closed unknown/invalid_field 或 safe diagnostic；合法 base response/result 仍成功；cache error 不反转 terminal |
| `BEH-ITEM-33-020` | malformed whole Provider response | ITEM-03 base parser/classifier 唯一决定 failed/reconciliation；ITEM-33 不得用 cache unknown 掩盖 base protocol failure |
| `BEH-ITEM-33-021` | base usage relation | ITEM-03先按descriptor closed relation产canonical base total：inclusive-subset不重复加cache detail，disjoint-additive安全求和，partial/invalid/overflow不伪reported；ITEM-33只并列投影read/write，不改base usage/pricing。Cache tier price未冻结则ITEM-03 cost=unknown，不用普通input rate伪精确estimate |
| `BEH-ITEM-33-022` | internal binding | present/absent internal record都精确绑定current invocation proof、Attempt、existing adapter ref、attachment receipt/use lease、descriptor、adapterSemanticVersion；present另绑定observation protocol，applied再绑定control/binding digest；invocation/runtime attachment identity不进semantic fingerprint或public/durable usage字段 |
| `BEH-ITEM-33-023` | public projection | public usage closed union包含 requestedMode、requestDisposition、metrics/outcome/requested/observed retention，best-effort-not-applied还含reason；无 Attempt/provider/ref/version/digest；public aliases独立定义，不索引internal Provider type |
| `BEH-ITEM-33-024` | observation absent / unreported | 三个opt-in dispositions public cache usage始终存在，internal 用 closed absent variant且metrics/outcome/retention typed unknown；best-effort-not-applied仍保留reason；不伪 observation protocol/digest；not_requested 无actual observation时才可omit |

## 4. Pure invalidation / stale classification

| ID | 场景 | 必须行为 / oracle |
|---|---|---|
| `BEH-ITEM-33-025` | compaction | ITEM-11 stable compaction semantic digest / context content变化 → `context_compacted`/`context_changed`；per-Attempt compaction receipt ref/digest churn本身不stale；旧control不可复用于new Attempt；无ledger/network |
| `BEH-ITEM-33-026` | model/adapter change | exact model fingerprint或adapter descriptor/implementation fingerprint变化 → model_changed/adapter_changed；runtime attachment receipt/use-lease或Attempt identity变化本身不stale |
| `BEH-ITEM-33-027` | tooling/messages/tools/prefix drift | stable system-tooling/messages/tools/serialized-prefix content+breakpoint semantic digest变化映射closed cause；cause按固定rank排序去重；不比较raw text/bytes或per-Attempt receipt digest |
| `BEH-ITEM-33-028` | capability/application-mode/effective-retention Policy drift | stable capability、effective `explicit_prefix_only` mode或retention semantics/duration/refresh/policy decision fingerprint变化 → stale；opt-in call重走Policy与control resolve；Policy receipt ref/revision churn但decision semantic相同不stale |
| `BEH-ITEM-33-029` | exact predecessor / same semantics / initial | 只有 ITEM-03 explicit prior binding 或 ITEM-04 retry/failover linkage 给出的 exact predecessor pair 可比较；stable semantics相同即current，即使Attempt/proof/attachment lease不同，但old control因proof mismatch不可复用。Initial/跨 Operation 无 exact predecessor跳过classifier并从current receipts/prefix构造fresh proof/control；已提供却foreign/nonlinked的relation fail closed |
| `BEH-ITEM-33-030` | no second lineage lifecycle | classifier 不做latest/session-wide lookup，不读写 repository、不采 Clock、不 CAS/lease/idempotency、不提供 explicit clear/remote delete；未来跨call诊断只由ITEM-03 explicit-prior-binding或ITEM-04 retry/failover owner签exact predecessor ref，ITEM-11只供semantic facts，ITEM-33不建lineage；disabled preference 是停止 control 的唯一 V1 App 动作 |
| `BEH-ITEM-33-031` | remote cache | stale decision 不调用 Provider、不声称 remote delete/expiry、不删历史 UsageReceipt 或修改已 dispatch 的 Attempt |

## 5. Final observation → UsageReceipt appendOnce → terminal ref bind

| ID | 场景 | 必须行为 / oracle |
|---|---|---|
| `BEH-ITEM-33-032` | normal terminal | final closed observation 或 opt-in closed absence → ITEM-33 pure internal/public usage → ITEM-03 future collision-free M-11 UsageReceipt additive WO把safe cache projection接入WO-013 canonical base proposal（不改变WO-013 P0 completion）→ WO-013 `appendOnce` immutable row → ITEM-04 single `settleAttempt` binds exact ref + terminal；ITEM-33不建second settlement capability |
| `BEH-ITEM-33-033` | append后、terminal bind前crash | Attempt仍nonterminal；durable orphan row允许存在但无list/public/query reachability；same command按WO03-013 deterministic ref/get/append replay后继续bind，network不重放 |
| `BEH-ITEM-33-034` | append/bind response lost | append loss按deterministic ref exact get；terminal bind loss inspect winner Attempt usage ref；same proposal replay，different conflict，unknown/corrupt reconcile；不blind append第二row |
| `BEH-ITEM-33-035` | cache observation invalid | base terminal proposal仍可append+settle并产bounded diagnostic；所有opt-in dispositions生成absent/invalid_observation typed-unknown projection（best-effort-not-applied保留reason），not_requested omit；不得terminal后late attach cache |
| `BEH-ITEM-33-036` | concurrent append / settle | ITEM-03 appendOnce同identity只一immutable row；ITEM-04 single writer只有一个terminal winner并只绑定refs；loser orphan不可消费；ITEM-33不建second lock/store/ledger |

## 6. 安全、隐私、容量、Mock 与 consumer

| ID | 场景 | 必须行为 / oracle |
|---|---|---|
| `BEH-ITEM-33-037` | unauthorized context / egress / control | ITEM-11/12在ITEM-33前拒绝；base egress hard deny/auto-cache unacceptable两种opt-in mode都fail；ITEM-12 cache-control receipt绑定`explicit_prefix_only`与retention duration/refresh facts；`control_not_authorized`只在base明确allowed时合法；denied fact不进Provider wire，cache不扩权 |
| `BEH-ITEM-33-038` | redaction / public errors | public/event/log/error无prompt、tool schema、reasoning、secret、endpoint/path、raw blob、stack、internal refs/version/digests；public错误仅existing owner code：module/slot=`CAPABILITY_UNAVAILABLE`、option=`MODEL_OPTION_UNSUPPORTED`、Policy=ITEM-12 accepted code；diagnostic redaction失败时suppress diagnostic，opt-in disposition仍typed unknown |
| `BEH-ITEM-33-039` | bounds / adversarial JS | exact scalar/string/array/byte bounds；retention duration `1..31_536_000`、closed refresh/application/token-relation；extra/missing、noncanonical number、negative zero、Proxy/accessor/symbol/cycle 拒绝；输出 deep copy/freeze |
| `BEH-ITEM-33-040` | no warming | reducers/application 不会为 cache 额外发 Provider 请求；任何 warm/keepalive 须未来独立 Operation+Policy/approval/budget 设计 |
| `BEH-ITEM-33-041` | pure Mock parity | TestKit 只封装 production pure reducers/projector，default disabled；无 Host/network/store/Clock/CAS 模拟或真实 hit/cost/TTL/privacy claim |
| `BEH-ITEM-33-042` | ITEM-24 safe event | ITEM-24 只消费 public-safe projection 或同等字段；不得接 raw observation/internal record/digest，不成为 usage writer |
| `BEH-ITEM-33-043` | packed consumer | clean consumer只从current `@prologue/sdk` existing Model option/UsageReceipt imports；no new subpath/deep import；module absent时omitted/disabled P0 behavior unchanged，explicit opt-in=`CAPABILITY_UNAVAILABLE` |
| `BEH-ITEM-33-044` | unknown version/protocol/corrupt receipt | descriptor semanticVersion/capability/application/retention/token-relation/control/observation/invocation-proof schema未知或relation不匹配时fail closed；不得把best-effort降成未声明reason继续，不向Provider施加或移除control后重试 |

## 7. 控制顺序不变量

1. Validate public preference；disabled立即进入canonical non-control path，cache-specific downstream calls=0。Explicit opt-in先通过M-11 module/core Usage readiness；缺失=`CAPABILITY_UNAVAILABLE`。
2. Best-effort/required才做 ITEM-03 exact model/adapter resolution → ITEM-06 current attachment receipt/use lease → ITEM-03 Attempt-bound invocation proof + owner-bound capability projection → ITEM-12 base-egress decision → ITEM-12 `explicit_prefix_only` cache-control decision → ITEM-11 Operation-scoped context facts → ITEM-03 current-Attempt serialized-prefix/one-breakpoint receipt。Base egress deny先于任何not-applied disposition。
3. ITEM-33 纯组合Attempt proof/semantic fingerprint/resolve；只有descriptor声明`explicit_prefix_only`才可applied → ITEM-03/04 dispatch fence重新核对current proof；pre-fence malformed/corrupt/stale fail closed，best-effort只对closed four reasons继续，网络调用遵循base decision。
4. ITEM-03 exact Provider adapter 唯一映射 native request、解析 raw、按declared base-token relation产canonical total并合并stream；ITEM-33只接closed final observation/cache detail。
5. ITEM-33 pure normalize以current process-local invocation proof验证present/absent后project → ITEM-03 future collision-free M-11 UsageReceipt additive WO把safe projection接入WO-013 canonical base proposal（不改变WO-013 P0 completion）→ WO-013 appendOnce → ITEM-04 settleAttempt只绑定exact ref；invocation/use-lease不持久化/不公开，cache错误不越权改base terminal。Unbound durable row public/query不可见；recovery复用WO03-013。
   Core Usage path缺失使explicit opt-in在module/start gate返回`CAPABILITY_UNAVAILABLE`；不存在per-Attempt settlement capability。Dispatch后append/settle uncertainty只走ITEM-03/04 unknown/reconcile，不生成cache-specific failure、late attach或去control retry。
6. Future call先由 ITEM-03/04 owner解析 exact predecessor；有 explicit link 才比较stable semantic fingerprint，foreign/nonlinked拒绝、跨 Operation 无 link 则skip并用current prefix生成新Provider request/key。无持久状态、latest lookup、Clock、clear或remote-delete command；semantic current不授权old control复用。

## 8. 与 ITEM-03 P0 / D-23 共存

- ITEM-03 P0 adapter 继续可以无 prompt-cache fields 完成；M-11 additive P1 不得回写其 P0 完成定义。
- ITEM-33 不拥有 production Provider adapter/capability/raw parser、Context serializer、Policy、UsageReceipt/Attempt storage 或 package/API baseline。
- 验收直接使用 current Contract/Behavior、WO、source、tests、Git diff/CI 与 packed consumer；不新增已退休的独立治理链。
