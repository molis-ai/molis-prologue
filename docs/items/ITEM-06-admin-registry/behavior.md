# ITEM-06 Admin Registry Behavior

Behavior version：`1.0.0-rc.22`。

`WO-ITEM-06-004-A` 已验收 Domain `policy`：`preserve_frozen_snapshot|revoke_on_next_use|deny_while_referenced`。未知字面为 `ADMIN_INPUT_INVALID`。reference count / evaluateDeletePolicy 仍归 004。008 / 010 整页仍 blocked。

`WO-ITEM-06-004-B` 已验收 Domain `capability`：`enabled|disabled`。未知字面为 `ADMIN_INPUT_INVALID`。disabled 的 `DELETE_NOT_ALLOWED` 应用语义仍归 004。

`WO-ITEM-06-005-A` 已验收 Domain ProductFunction freeze 计划：Function 1 entry + Contract 2 distinct 且按 id code-unit/revision 排序。形状非法为 `ADMIN_INPUT_INVALID`。当前owner按ITEM-05 `WO-ITEM-05-017`归Function core Domain；历史WO保留旧路径。persist / capability digest 仍归既有Contract。不得把 007 / 008 / 010 整页标 ready。

`WO-ITEM-06-005-B` 已验收 Application 1+2 freeze persist：closed 十键 → 两次已有 `freeze()`。capability digest 只由 factory 注入。形状非法为 `ADMIN_INPUT_INVALID`。当前owner按ITEM-05 `WO-ITEM-05-017`归Function core Application并经Function freeze-only Port结构化消费Admin service；当前无production composition，不创建unused adapter，历史WO保留旧路径。不改 `freeze-service.ts`。callContext / 007 / 008 / 010 整页仍归后继。

`WO-ITEM-06-005-C` 已验收 Domain 1+2 entry 对账：一次 005-A，声称 `{ref,expectedFingerprint}` 必须 exact。当前owner按ITEM-05 `WO-ITEM-05-017`归Function core Domain；历史WO保留旧路径。不打开 FrozenResourceReceipt。不得把 007 / 008 / 010 整页标 ready。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-06-001 | Happy path | typed create→exact get/fixed-raw-order list→update→delete；registration从完整next definition投影live state | revision 单调；可选factory-fixed projection只产生`active\|disabled`并允许domain reducer驱动双向state变化；resource row只用唯一`AdminStoredRecord live\|tombstone` codec；record/snapshot/tombstone deep-frozen，所有canonical `Uint8Array`仅detached copy且无shared buffer；list每次恰好投影一个Host raw page并跳过tombstone，filter canonical bytes最多65536、summary最多524288，原样保留snapshot digest/next cursor；shared-ledger receipt ref exact、tombstone minimal；audit projection可异步 |
| BEH-ITEM-06-002 | Validation/deny | invalid definition/filter/query codec/limit/cursor shape、public owner/kind/sort/policy/capability/state override、cross-owner ref、disabled/revoked use、delete exact live revision已到`2147483647`，registration state projection throw/Promise/非`active\|disabled`，或callback error为extra/accessor/inherited/Proxy/非phase allowlist | invalid public input在I/O前拒绝；cross-owner与不存在同形；same-owner exact deleted ref为`RESOURCE_TOMBSTONED`；delete capability disabled唯一为`DELETE_NOT_ALLOWED`；revision exhaustion在ledger-first current read后、reference前返回nonterminal `CONTRACT_MISMATCH`；state projection failure在resource/reducer后、Clock/prepared前同样nonterminal且ledger absent；exact-current update reducer可将确定性invalid next definition作为`ADMIN_INPUT_INVALID`写rejected-r1，same-key replay不重读resource/reducer；其他malformed callback verdict不terminalize；无filter/cursor/owner/raw cause回显 |
| BEH-ITEM-06-003 | Cancel/timeout | list 调用前取消，或 Host 已消费 cursor 后 response 丢失/上层取消 | 前者 Store call 0；后者不伪造 page、不自动 replay cursor，只能从无 cursor 开始新 snapshot query；mutation either absent or exact committed receipt |
| BEH-ITEM-06-004 | Idempotency | duplicate create/update/delete command，包含command A成功、command B成功后再次replay A | 三类command从同一个durable mutation ledger返回byte-equivalent原receipt/error；create/update用fixed phase codec与prefix/header/intent/receipt/error exact bytes，terminal error只来自closed safe projection经唯一AdminError factory重建后的phase-allowlisted business verdict；update reducer的`ADMIN_INPUT_INVALID`形成prepare rejected-r1并同样durable replay；prepared恢复/terminal replay不重新求值registration reducer/state projection、不采样Clock、不运行patch/policy、不读取另一guard或增加revision；different fingerprint conflict |
| BEH-ITEM-06-005 | Crash/recovery | create/update/delete在ledger prepare、resource或guarded tombstone commit、ledger finalize任一边界崩溃，或commit成功但response丢失 | retry先读同一ledger；prepared只重放exact phase，proven commit后finalize原receipt；RuntimeHostError只在单一调用点catch中由kernel唯一factory重建；unknown Store/Clock分别归一`STORAGE_UNAVAILABLE/CLOCK_UNSAFE`且不terminalize；resource commit以外的`REVISION_CONFLICT`绝不洗成Admin business error；unknown/corrupt不猜结果、不新建revision |
| BEH-ITEM-06-006 | Concurrency | two updates same expectedRevision，或prepared create/update在resource-row CAS落败 | one success；只有exact resource commit site的coherent Store conflict按command新建Admin error并terminalize loser `rejected-r2`（create=`RESOURCE_ALREADY_EXISTS`，update=`REVISION_CONFLICT`）；其余site保持Runtime owner/归一且不terminalize；no last-write-wins |
| BEH-ITEM-06-007 | Frozen delete/use | same-kind two-pass freeze期间或之后resource update/delete；frozen-use current-row read与update/delete竞争；active reference add/remove与deny-delete竞争；Contract-declared no-active kind delete/restart | two-pass任一row drift统一`REF_STALE`且无bundle，稳定两遍产生一个coherent old bundle；use read先赢则签发old snapshot lease且不被后续mutation追溯撤销，mutation先赢则live newer仍用old snapshot、disabled/revoke/deny按fixed policy拒绝或preserve；active relation truth与tombstone共用领域线性化点；no-active factory只提交target row；无runtime policy choice、silent latest、dispatch-fence反向前置或cross-record Host安全声明 |
| BEH-ITEM-06-008 | Attachment / restart | full descriptor + opaque non-null object-or-function identity attach→resolve-use-lease→detach，或definition restored但callback未reattach | 每Runtime instance只有一个process-local slot owner；registry只以`typeof`验证allowlist并以`Object.is`比较identity，不读/调用/冻结/hash/serialize callback；same identity exact retry返回原receipt，different identity为duplicate，version/fingerprint drift为mismatch；lease返回原reference；已发lease不被后续detach撤销，detach先赢则resolve missing；restart registry为空，Admin inspect/list正常，full-descriptor exact reattach前execution `ATTACHMENT_MISSING`；callback/lease从不持久化 |
| BEH-ITEM-06-009 | Cursor consistency | page间mutation；raw页含tombstone或filter造成sparse/empty；cursor被改owner/kind/filter/query/stored-record codec/window、tamper、restart、顺序或并发replay | Host immutable raw window始终按`(id code-unit,revision numeric)`继续；tombstone只在当前页跳过，sparse/empty page在`nextCursor`存在时仍可继续；非法/重放token为`CURSOR_INVALID`；ITEM-06无第二cursor/cache或cross-owner/live-row injection |
| BEH-ITEM-06-010 | Redaction | definition has auth ref/prompt/body/private metadata，filter/cursor 含 caller text | list 只含 domain allowlist summary + Host snapshot digest/opaque cursor；error/tombstone 只含 fingerprint/safe ref；未命中 definition、filter/cursor 原文、owner 不进入 page/error/log |
| BEH-ITEM-06-011 | Single owner | Admin、Agent Tool、ITEM-30 migration/compat mutate same resource | all call same domain application service/CAS；architecture gate rejects bypass repository |

ACT-ITEM-06-009 把 BEH-011 收成 current-tree import 图：value-import 三个 generic write factory 只允许声明的 `writeOwner` / `delegates` / kernel generic / conformance kit。`import type` 允许。compat / Tool execute / migration 旁路为 `WRITE_OWNER_BYPASS`。脚本不改写源文件，不消费 008 matrix。控制顺序见 CTR-ITEM-06-009。
| BEH-ITEM-06-012 | Mock/domain parity | each of 14 resource kinds runs kit；delivery/UI-control run negative registration assertion | 14个domain-owned factory必须当次返回`production_adapter/domainMatrixEligible=true`完整result；scripted/手填/partial/stale evidence不能进入matrix；MemoryHost与production Host各自唯一拥有cursor/window且七项Host claim仍exact excluded；N/A不产生registry writer |
| BEH-ITEM-06-013 | AppData/product boundary | ITEM-27 registers collection and four consumers use product data | only collection definition enters Admin; records/product entities stay ITEM-27/App owner |
| BEH-ITEM-06-014 | Admin module-core dependency inversion | 尝试机械搬`kernel/admin`；按module先收回core/testing consumer；再迁Admin core/adapters；最后原子改写暂存边并扫旧路径/双owner | 机械搬在layer gate fail closed，不加exemption/shim。合法runtime路径为foreign core/application→same-module core Port→adapter/registration→Admin use-case→Admin Port→Host/Storage adapter，composition只做注入；domain不依赖Port，ports不依赖Admin。Phase A仅冻结的adapter/registration/composition和两份Admin-owned global testing可暂连唯一旧owner；public/state/wire/bytes/error/recovery不变。每个Admin切片独立验收，Phase B以AST/import-resolution gate证明`kernel/admin`、旧testing import和双owner归零 |
| BEH-ITEM-06-015 | Frozen command-key read | response loss/restart后foreign recovery只有exact session、stable operation ID与original key；current operation revision及由它派生的current capability digest或current resource已漂移；row absent/corrupt/unavailable，或read与freeze并发 | captured owner/kind+key只读derived revision-1 bundle最多一次；absent合法；present以existing codec/envelope/header重证，并用stored historical exact operation revision/resources/stored capability digest/factory facts重算row内original command后返回detached/deep-frozen original receipt。same-key session/operation-ID drift=`IDEMPOTENCY_CONFLICT`；capability/selection/requirements/payload equality由consumer拿receipt后验证。corrupt/unavailable/unknown保持Runtime owner；无current read/write，不证明historical resolve成功或授权use/dispatch |

ACT-ITEM-06-018 revision 2 已`ready/done/accepted`；fresh joint scoped A级Contract review=`ACCEPT 0/0/0`，fresh scoped A级implementation review=`ACCEPT 0/0/2`。本状态同步不改变BEH-ITEM-06-015的任何observable behavior。

ACT-ITEM-06-002 的source owner固定为：`ExactRef/OwnerScope`从`kernel/identity.ts`直接type-import，Runtime error从`kernel/runtime-error.ts`直接消费，Host contract只拥有真实Port/receipt/Clock types。`host/contract.ts`与`host/errors.ts`的compatibility re-export不能作为新Kernel implementation dependency；ACT-ITEM-02-012未完成不阻塞已accepted injected ClockPort/ACT-ITEM-02-002-C reading validator。

ACT-ITEM-06-002-A 只在原factory增加optional registration-fixed `stateProjection`。optional field/descriptor必须closed own-data且descriptor absent精确保留create active/update current-state兼容语义；descriptor present时create/update先经accepted immutable boundary验证、复制canonical完整next definition，malformed raw reducer/adapter shape不进入callback，再各调用projection一次并验证exact `active|disabled`后才调用Clock。结果随原snapshot进入prepared intent；projection failure保持ledger absent，prepared恢复与terminal replay调用0。public method不接受state/projection，ITEM-06不因此新增Store、ledger、cache或domain reducer owner。

ACT-ITEM-06-002-B 不改callback union或error vocabulary，只把既有`ADMIN_INPUT_INVALID`加入update prepare的两层closed phase allowlist。它只在ledger absent、exact current live/revision已证明后由registration reducer返回，形成prepare `rejected-r1`；Clock/state projection/resource commit为0。same-key replay只读terminal ledger；create/delete/apply仍拒绝该code，throw/forged/malformed verdict仍为nonterminal `CONTRACT_MISMATCH`。domain application负责把generic invalid投影为自己的public issue/path，ITEM-06不解释no-op。

ACT-ITEM-06-003-A 只把query descriptor的filter/summary ceiling分别固定为65536/524288。summary仍经过safe-value copy与两次canonical bytes equality/size检查；filter、query fingerprint、sort、one raw page、sparse/empty continuation和Host cursor语义不变。

ACT-ITEM-06-002 durable oracle固定create/update codec ID分别为`admin-mutation-create-phase`/`admin-mutation-update-phase`、version 1、intent/receipt各最多491520 bytes；intent、receipt、ledger prefixes与ordered JSON tuple逐字以Contract rc.9 / WO revision 3为准。fixture必须直接携带这些literal hex，不能在candidate test中调用production encoder或digest helper生成expected；oversize、noncanonical、self-field或cross-link漂移在写相应Store row前失败。

## Freeze / frozen-use lease matrix

bundle只属于同一owner、同一resource kind；`freeze`先查immutable bundle row，再按canonical order完成资源pass A、deterministic attachment binding、同序pass B，最后才读取一次Clock并完成bundle。业务`commandFingerprint`在资源读前已确定并存入bundle；Store `commitFingerprint`在完整bundle后才由accepted `computeAtomicCommitFingerprint`对exact commit tuple计算，只写`StoreCommit.inputFingerprint`并与Store receipt比较，不得回填bundle。`readBundle`只读恢复原receipt；`resolveForUse`每次都先验证bundle/scope/context，再读取一次current resource row作为use线性化点。frozen snapshot永远来自bundle，不切换latest；capability context只做equality binding，不是Policy、approval、dispatch或Host capability证明。

| Case | Linearization / trigger | Exact observable result | Durable/process fact |
|---|---|---|---|
| first exact freeze | all rows在pass A/B之间保持same ref/value digest | canonical old snapshots + fixed policies/descriptors + 业务command fingerprint写入一个bundle revision 1；Store receipt exact返回另一commit fingerprint | Clock/helper/Store commit各一次；shared mutation ledger/第二index写0；commit fingerprint/Store receipt不进bundle |
| pass drift | 任一row在两遍间update/delete/ABA-invalid drift | `REF_STALE`；不第三遍、不返回mixed set | bundle/Clock写0 |
| existing replay | existing same freeze key + same business command | 原byte-equivalent receipt；resource/Clock/binding/helper/commit调用0 | bundle-first get恰好一次；immutable winner row不改 |
| same command / different bundle | two same-key caller的business command fingerprint相同，各自accepted Clock reading不同使value/Store commit fingerprint不同 | Store loser的`IDEMPOTENCY_CONFLICT`只触发winner get；winner business fingerprint相同时两个service caller都返回winner original receipt | 一个bundle row；loser不重用自己candidate，不将Store conflict误报为Admin conflict |
| after-commit response loss | Store已commit但receipt未交付 | 当次保持Runtime error且无automatic second commit；caller显式same-input retry的bundle-first get返回winner original receipt | explicit retry的resource/Clock/binding/helper/commit调用0；Store row/ledger不改 |
| recovery read | exact bundle ref/digest/scope/context | `readBundle`返回原detached/deep-frozen receipt；不读current/latest | bundle只读一次；resource/Clock/binding/attachment调用0 |
| command-key absent | captured owner/kind + incoming key的derived revision-1 row不存在，或并发freeze尚未commit可见 | frozen `{kind:"absent"}`；不fallback current resolve/freeze，不scan/list/latest | bundle get恰好一次；write/resource/Clock/binding/attachment/commit调用0；caller决定是否reconcile/later read |
| command-key present | row通过existing codec/envelope/header；stored session exact、stored operation ID与incoming stable ID相同；current operation revision及current capability digest已漂移 | 用stored historical exact operation revision、resources与stored capability digest重证stored command fingerprint，返回frozen `{kind:"present",receipt:original}`且fresh no-alias | bundle get恰好一次；current operation/resource/Clock/binding/attachment/commit调用0；receipt不是resolve proof/use lease |
| command-key caller drift | same key但session exact或operation ID不同 | `IDEMPOTENCY_CONFLICT`；不返回stored scope/receipt | one get/no write；stored historical operation revision不与current revision比较 |
| command-key consumer payload drift | same session/operation ID/key，但current capability digest、selection、requirements或payload与历史command不同 | Admin仍只完成stored command self-proof并返回present；consumer必须对receipt做owner-specific equality验证并fail/reconcile closed | capability digest不在Admin input；Admin不解释consumer command，也不把payload drift误报Admin conflict |
| command-key corrupt/unavailable | codec/envelope/header/receipt/command cross-link损坏，Store unavailable/unknown/response loss，或hostile Store result | existing ITEM-02 `STORAGE_CORRUPT/STORAGE_UNAVAILABLE` safe error；不洗成absent/present/conflict，不second read | consumer可映射reconciliation；无current read/fallback/write |
| same key different command | bundle-first fingerprint mismatch | `IDEMPOTENCY_CONFLICT` | resource/Clock/binding调用0 |
| live same/newer use | current-row read看到active live same ID且revision不低于frozen | 返回bundle内old snapshot lease；不silent latest | observed current ref/digest进入use digest |
| disabled use | current-row read看到disabled live | `RESOURCE_DISABLED` | attachment调用0 |
| preserve tombstone | current-row read看到matching preserve tombstone | 返回old snapshot lease | tombstone/bundle不改 |
| revoke tombstone | current-row read看到matching revoke tombstone | `RESOURCE_REVOKED` | attachment调用0 |
| deny tombstone | current-row read看到matching deny tombstone | `RESOLUTION_DENIED` | historical bundle不算active reference |
| capability drift | internal context digest不同 | `RESOLUTION_DENIED` | current row/attachment调用0；不求值Policy |
| use vs update/delete | use read先或mutation先 | read先：issued lease继续有效；mutation先：按winner current record裁决 | 无dispatch-fence、lease ledger或追溯撤销 |
| attachment restart/race | descriptor存在且registry missing/mismatch；或resolve/detach竞争 | exact `ATTACHMENT_MISSING/MISMATCH`；resolve先的CTR-006 lease继续，detach先则失败关闭 | callback/lease只在current process，永不持久化 |
| caller cancel/timeout | pre-call cancel，或outer caller在Store/resolve pending时放弃结果 | API无signal/deadline；pre-call不得调用service，in-flight不猜outcome；freeze只以same input/key bundle-first retry，abandoned resolve不执行callback | resolve无durable row；至多消费一个process-local attachment lease sequence |
| corrupt/cross-link/oversize | bundle/stored record/descriptor/codec违反accepted shape或size | `CONTRACT_MISMATCH`或ITEM-02 `STORAGE_CORRUPT` | 不发布partial bundle/use lease |

Mock必须通过同一AtomicStore/Clock/codec/binding/attachment ports运行本矩阵；Memory/scripted double不能替代Host durability、cross-process、Policy、dispatch或sandbox证据。consumer每次pre-dispatch use取得一次lease，不跨attempt缓存；已有dispatch receipt/reconciliation继续由ITEM-04/10 owner处理。

## Conformance kit behavior matrix

`ACT-ITEM-06-007`只验证typed production adapter在可观察Contract/Behavior上的parity；不实现领域adapter/repository，也不把scripted double或Memory result提升为production/Host证据。十个scenario按固定顺序、固定derived seed运行；任一失败不返回partial pass或更新domain matrix。

| Scenario | Factory / input | 必须观察到 | 不可声明或替代 |
|---|---|---|---|
| `happy-crud` | production factory，primary/fresh/no fault | create revision1 → exact get/one-page list → update revision2 → delete typed tombstone；receipt/ref/error policy与descriptor exact | kit直接写repository、generic JSON CRUD、physical/null delete |
| `validation-error-parity` | malformed typed input与fixture声明的业务冲突 | applicable stable Admin codes的`message/code/retry/recovery` exact；RuntimeHost error保留owner；invalid前effect 0 | runner复制error table、用raw throw/message判断、泄漏input/cause |
| `copy-freeze-immutability` | caller input在调用后修改，返回对象尝试修改 | ref/snapshot/page/receipt/tombstone/frozen bundle/descriptor metadata detached、deep-frozen、no alias；callback保持opaque且不被freeze | 仅靠TypeScript readonly/shallow freeze、把callback序列化或冻结 |
| `owner-isolation` | 同seed/resource ID的primary与foreign lane | foreign get/update/delete同形not-found且无current revision/owner；两个durable projection无cross-write | factory接收raw owner/runtime ID、kit建owner index或跨owner super-admin |
| `idempotency-crash-replay` | same/different key、A→B→A及四closed fault points | original byte-equivalent terminal；different fingerprint conflict；retry不重复Clock/patch/guard/resource revision/bundle | scripted state/Map冒充durability、runner重建旧receipt或自动换seed |
| `mutation-concurrency` | two update callers same expected revision | one success、one stable conflict；no last-write-wins；projection只有winner revision | kit mutex/queue成为第二mutation owner |
| `tombstone-policy` | registration-fixed capability/policy；exact/foreign/stale/deleted refs；领域factory能经既有application setup产生的applicable reference verdict | enabled/disabled唯一delete verdict；同registration只验证其fixed policy；same-owner tombstone get/use结果与Contract exact；active-reference race与no-active eligibility仍只由各owner source/test证明 | runner覆盖policy/capability、暴露reference/repository setup Port、global reference index、把generic target-row factory用于已有active relation、或声称cross-record atomicity |
| `query-window-cursor` | all/none/primary filters，domain-owned arbitrary closed Summary，sparse/empty raw page，changed query/replay cursor | list-all/list-primary与fixture完整`expectedSummaries` sequence做closed own-data/array/bytes/detachment exact比较；summary allowlist与raw order exact；one Store page；sparse/empty continuation保留Host cursor；invalid cursor稳定映射 | 读取或宽松接受top-level id/ref.id/alternate identity字段，kit签发/解析/cache cursor、overscan、声称token不可伪造/single-use/restart已由kit证明 |
| `frozen-resolution` | `service.freeze` + required `frozenUse.readBundle/resolveForUse`；same-command/different-candidate two-caller overlap、exact replay/stale/disabled、context drift、after-commit response loss与registration policy的pre-dispatch use | 两caller都返回durable winner；receipt exact且immutable；readBundle只恢复原receipt；resolve不silent latest；preserve/revoke/deny遵循accepted CTR-005；same key replay不重复resource/Clock/binding；response-loss当次保持Runtime error且无auto winner read/second commit，explicit retry只bundle-first get | 第二bundle registry、Store/bundle-row handle、scripted compare-and-commit冒充Host durability、把业务command fingerprint当Store fingerprint、把capability digest或lease当Policy/dispatch证明 |
| `attachment-lifecycle-restart` | descriptor capability存在时，attach/retry/duplicate/mismatch/lease/detach/restart | 只调用adapter返回的唯一production registry；restart durable definition仍可inspect但callback missing；exact reattach后new receipt | kit/fixture第二callback Map或lease owner、callback persistence、scripted double成为domain pass |

Production result固定`domainMatrixEligible=true`但仍携带七项exact Host-only exclusions；scripted self-test固定`false`、只通过`CTR-ITEM-06-007`且`passedBehaviorIds=[]`。descriptor缺optional `attachment` 时只跑absence negative assertion；不得为凑case创建registry。Host identity authenticity、跨进程mutation durability、cursor密码学/重放/restart、reference transaction、multi-resource Host transaction、dispatch-fence guard、OS sandbox/secret enforcement不由kit证明；CTR-005的same-kind two-pass/one-row结果不以其中任一项为前置，只有consumer另行声明更强能力时才回到对应owner验证。

ACT-ITEM-06-007 的 exact seven-claim tuple 与 deep-freeze 算法可以放在中立 kernel path，但 owner 不随文件位置转移。testing wrapper 与所有 production registration 必须消费同一个 ITEM-06 seam：testing 原导出保持同一 frozen identity/值语义，production 不得从 `testing/` 建立 value/runtime edge。copy/freeze、descriptor/evidence bytes/digest、十场景顺序、错误、调用次数、freeze/use、restart 与并发结果全部不变；领域 Item 只能为自己的 production consumer 增加 import-direction gate，不能复制 tuple/helper 成为第二 owner。

每个adapter的read-only projection除bounded ref/digest arrays外只可携带Contract固定19项nonnegative safe-integer call counters；runner用checkpoint delta验证one-page、replay、readBundle、frozen-use与attachment调用次数。freeze race令`n=resources.length`时，two-caller exact delta为`serviceFreeze=2,storeGet=4*n+3,storeCommit=2,clockNow=2`且只有一个bundle digest；after-commit response-loss first call exact为`1,1+2*n,1,1`并保持Runtime error，explicit retry exact为`serviceFreeze=1,storeGet=1,storeCommit=0,clockNow=0`。counter不能reset、inject fault、返回Port/registry handle或进入domain matrix正文，`inspectDurableState`自身不计数；literal candidate fingerprint/helper tuple仍由WO-005 direct fixture/test证明。

ACT-ITEM-06-007-A只修正query scenario的Summary比较：full expected value和顺序是唯一identity/projection oracle。ref-shaped synthetic regression证明无顶层id假设，但不把ref变成generic约束；只要完整projection不等、顺序漂移或与fixture共享data object，即使某个identity字段碰巧相同也必须失败。其余scenario、call counts、result/evidence与Host exclusions不变。

## Domain matrix aggregation behavior

ACT-ITEM-06-008是test-only evidence aggregator，不是registry、runtime service或第二conformance runner。它固定消费14个exact static named production factories和2个accepted N/A source assertions；normal test只读fixture/manifest/source，不生成或修复文件。

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| complete aggregate | 14个factory均以fixed kind seed完成十scenario，2个N/A成立 | descriptor/result/source pins逐项匹配，14 row digests + 2 N/A digests产生一个exact matrix digest | 手填result、复用旧CI JSON、只跑部分scenario |
| missing/duplicate/unexpected | registration kind少一、多一、重复、alias或顺序漂移 | whole matrix failed；无pending/skip/partial pass | 用latest/name/目录扫描补factory，忽略extra row |
| ineligible evidence | scripted self-test、cast伪装、`domainMatrixEligible=false`或manifest-only result | factory/result交叉检查失败；不聚合evidence digest | scripted double、空adapter、Memory result冒充Host claim |
| source/version drift | exact CTR/BEH/registration path、declared version或SHA变化 | 对应factory call前failed；维护者review后由ACT-008 owner重pin并全量重跑 | 相近ID/range替代、自动update expected digest |
| partial production failure | 第N个factory/scenario失败或test crash | 已通过行只存在当前process memory；manifest write 0；后续重跑从第一行开始 | 缓存green rows、failure换seed、partial manifest |
| Host exclusions | 任一descriptor/result缺、增、改名或重排七项Host claim | whole matrix failed；pass仍只代表typed observable parity | 把excluded claim写成passed或用Mock补证 |
| explicit N/A | ITEM-29/31 owner Contract明确非Admin definition且forbidden path/kind absent | delivery/UI-control各产生一个negative assertion digest；无factory/result | disabled/fake registration、只因文件当前不存在就宣称N/A |
| concurrent update | 多domain source并行落地或两个branch同时更新shared manifest | domain source可并行；matrix仅ACT-008 owner串行合并并全量重算；merge conflict显式解决 | last-writer-wins拼接row/matrix digest |
| redaction | fixture/result/error含private marker | manifest/failure只含safe kind/target/CTR/version/digest；不含owner/body/callback/cursor/raw cause/path | 把raw test failure或absolute source path持久化 |

Fixture v1冻结14+2 topology与negative variants；manifest v1在topology不变时可由唯一owner更新reviewed source/evidence digests。kind/owner/CTR/delete/N/A、suite scenario或canonical preimage变化必须新schema/contract review，不能best-effort兼容旧matrix。

## Query raw-window / cursor behavior matrix

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| fixed raw order | 同 kind rows 乱序写入，definition 内的 name/priority 与 ID 顺序不同 | AtomicStore 仅按 `id` UTF-16 code unit、再按 revision numeric 返回；ITEM-06 保留该顺序 | domain-field/global/local sort、`localeCompare`、插入顺序 |
| one raw page | raw page 有 `limit` 条，只有部分命中 filter | 恰好一次 Store list；只返回命中 summaries；Host `snapshotDigest/nextCursor` 原样保留 | 连续扫描后页填满 items、缓存 overscan row |
| typed tombstone filtering | raw page含`AdminStoredRecord.tombstone` | 验证tombstone cross-links后跳过；不调用domain `matches/projectSummary`；Host cursor/digest原样保留 | AtomicStore `null` tombstone、把tombstone当definition、为填页继续扫描 |
| sparse continuation | 当页命中数小于 `limit`，Host 返回 `nextCursor` | 返回 sparse page + same Host cursor；caller 可继续 | `items.length < limit` 当作结束、改写 cursor |
| empty continuation | 当页零命中，Host 仍返回 `nextCursor` | `items=[]` 且 cursor 保留；这是正常非终止 page | 丢 cursor、内部自动扫下页、空页当 error |
| terminal page | Host 返回最后 raw page，无 `nextCursor` | 无论 summaries 是否为空，都只由 cursor 缺省表示 window 结束 | synthetic end flag/token、按 items 数推测 |
| immutable continuation | 第一页后 create/update/delete | 后续 raw page 仍是第一页 window 的 exact bytes/ref/revision/snapshot digest | live rescan、将新 revision 注入旧 chain |
| unique cursor owner | token continuation/replay/tamper/restart/binding drift | Host 按 owner/kind/query fingerprint/Store codec/window/raw last tuple 验证并 single-use；ITEM-06 只 pass-through | `cursor.ts`、base64 JSON/HMAC、offset/page number、Item-06 cursor row/Map |
| post-consumption failure | Host 已消费 token，后续 projection 失败或 response 丢失 | 无 partial page；不 replay；无 cursor 开始新 query | 猜 token 未消费、将缓存 page 当 durable truth |

## Delete / reference linearization matrix

| Case | Linearization winner | Delete result | Reference result | Durable fact |
|---|---|---|---|---|
| capability disabled | registration validation | `DELETE_NOT_ALLOWED` rejected ledger r1 | no call | resource/reference unchanged |
| preserve/revoke, exact guard | guarded tombstone transaction | success | existing refs remain governed by frozen-use policy | typed tombstone + shared ledger receipt r2 |
| deny, inspect count > 0 | reference truth | `RESOURCE_IN_USE` rejected ledger r1 | unchanged | resource stays live |
| deny count 0, reference add first | reference add transaction | `RESOURCE_IN_USE` rejected ledger r2 | success | resource stays live；prepared guard不可替换 |
| deny count 0, delete first | guarded tombstone transaction | success | `RESOURCE_TOMBSTONED` | typed tombstone + shared ledger receipt r2 |
| reference remove / non-deny guard drift | reference mutation | `REVISION_CONFLICT` rejected ledger r2 | success | resource stays live；caller用new key刷新 |
| two deletes, same live revision | first guarded tombstone | winner success；loser `RESOURCE_TOMBSTONED` | N/A | loser不能返回winner receipt |
| declared no-active, exact target commit | AtomicStore target-row CAS | success | N/A | guard revision/count=`0/0`；同declaration+target restart digest不变；Store commit恰好一次 |
| declared no-active, target revision conflict | AtomicStore target-row CAS | `REVISION_CONFLICT` | N/A | target row unchanged；不读写第二row，不声称reference transaction |
| malformed/mismatched no-active declaration | factory/registration validation | `CONTRACT_MISMATCH` | no call | Store/ledger/reference effect 0；无fallback count=0 |
| public/runtime no-active override | delete command closed validation | `ADMIN_INPUT_INVALID` | no call | Store/ledger/reference effect 0；registration declaration不变 |

`RESOURCE_REVOKED`不出现在delete matrix；它只属于WO-ITEM-06-005对`revoke_on_next_use` tombstone的下一次未dispatch frozen use。same delete ledger identity先于current resource检查，因此原command replay返回原receipt/error；different identity面对tombstone才返回`RESOURCE_TOMBSTONED`。

`createNoActiveReferenceTruthAdapter`只接受domain registration源码硬编码的closed declaration，且只适用于owner Contract明确没有active reference create path的kind。`artifact`与`app-data-collection`已经有active relation；若其registration使用该factory，source review/domain conformance必须失败，generic factory本身不内置kind denylist。它们的deny-while-referenced activation仍等待各自transaction adapter。新增第一条active create path前必须先替换factory，不能依赖旧declaration或process-local状态继续删除。

Current `permission-rule-set`遵循同一矩阵：ITEM-12一个exact set revision只写一个immutable aggregate row，registration固定`enabled/revoke_on_next_use`；`CTR-ITEM-12-006`当前没有durable active reference create path，所以no-active guard为`0/0`并只提交target row。逐rule rows、ephemeral profile/evaluator inputs或另建Store都不能改变该结论；未来新增durable active relation时必须先替换adapter，旧declaration立即失去activation资格。

## Executable attachment / lease matrix

| Case | Linearization winner | Exact observable result | Durable/process fact |
|---|---|---|---|
| first attach | new attachment generation + opaque non-null object/function identity | frozen receipt；slot保存full descriptor + 原callback reference | 只在当前registry memory；callback只经`typeof`/`Object.is`，不进digest/codec/log |
| same descriptor + same callback retry | existing slot | 返回原byte-equivalent receipt；generation不增加 | 没有第二receipt cache |
| same descriptor + different callback | existing slot | `ATTACHMENT_DUPLICATE`；不替换callback | 原slot不变 |
| same exact ref/key + version或fingerprint drift | existing slot | `ATTACHMENT_MISMATCH`；不silent replace | 原slot不变 |
| resolve vs detach，resolve先 | use lease issuance | resolve返回old generation lease；detach随后删除slot；issued lease仍供当前pre-dispatch call使用 | 无lease Map/持久化；后续resolve missing |
| resolve vs detach，detach先 | detach | detach删除slot；resolve `ATTACHMENT_MISSING` | 已删除slot不生成detached tombstone |
| detach→same descriptor reattach→old detach | new attach generation | reattach receipt不同；old expected receipt digest为`ATTACHMENT_MISMATCH`，不能删new slot | receipt guard关闭ABA |
| process restart | registry recreation | definition/frozen descriptor仍可inspect；resolve missing直到exact reattach | oldcallback/receipt/lease不恢复 |

attachment方法无I/O且同步；validation后slot set、lease sequence allocation或slot delete就是唯一线性化点。invalid/missing/mismatch/duplicate均不消耗generation/lease sequence，不读取其他slot，不回显descriptor text、callback、runtime ID或raw cause。`undefined/null/string/number/boolean/bigint/symbol` identity在lookup前invalid；合法object/function本体不得读取property/prototype/ownKeys，不调用、不clone/bind/freeze/hash/serialize。callback invocation、dispatch fence、effect receipt与reconciliation不属于registry；consumer只能在既有ITEM-04/10 pre-dispatch流程持有lease。

## 实现期 failure 与 handoff 行为

- Reducer/type/query Action failure has no data effect；mutation outcome only from typed stored-record revision + shared mutation ledger。首次ledger prepare冻结create/update Clock+live record或delete tombstone+reference guard及phase key；恢复不得重新取时、运行patch、重选policy或读取另一guard。
- committed tombstone/revision is immutable and not rolled back；compensation is a new explicit revision where domain permits，never history rewrite。
- attachment registration is process-local；只有full descriptor + same opaque object/function identity attach可safe retry。resolve只发当前process use lease并返回原reference，detach以current receipt digest防ABA且不追溯撤销已发lease；callback effects在registry外，不能在此重放。domain不得为object创建callable wrapper/cache/第二identity。
- domain matrix row is not pass until exact CTR/delete policy/production+Mock evidence all present；partial aggregate remains failed。
- new kind/policy/error、generic public JSON、cross-owner API or repository bypass triggers contract review and stops execution。
- Handoff must include model-based seeds、delete matrix、14 domain rows、2 N/A assertions、write-owner graph、API diff、applicable Git/CI results、无未决问题; reviewer rejects otherwise。
