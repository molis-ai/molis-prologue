# ITEM-06 Admin Registry Behavior

Behavior version：`1.0.0-rc.8`。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-06-001 | Happy path | typed create→exact get/fixed-raw-order list→update→delete | revision 单调；resource row只用唯一`AdminStoredRecord live\|tombstone` codec；list每次恰好投影一个Host raw page并跳过tombstone，原样保留snapshot digest/next cursor；shared-ledger receipt ref exact、tombstone minimal；audit projection可异步 |
| BEH-ITEM-06-002 | Validation/deny | invalid definition/filter/query codec/limit/cursor shape、public owner/kind/sort/policy/capability override、cross-owner ref、disabled/revoked use | Store/domain execution前拒绝；cross-owner与不存在同形；same-owner exact deleted ref为`RESOURCE_TOMBSTONED`；delete capability disabled唯一为`DELETE_NOT_ALLOWED`；无filter/cursor/owner/raw cause回显 |
| BEH-ITEM-06-003 | Cancel/timeout | list 调用前取消，或 Host 已消费 cursor 后 response 丢失/上层取消 | 前者 Store call 0；后者不伪造 page、不自动 replay cursor，只能从无 cursor 开始新 snapshot query；mutation either absent or exact committed receipt |
| BEH-ITEM-06-004 | Idempotency | duplicate create/update/delete command，包含command A成功、command B成功后再次replay A | 三类command从同一个durable mutation ledger返回byte-equivalent原receipt/error；不重新采样Clock、运行patch/policy、读取另一guard或增加revision；different fingerprint conflict |
| BEH-ITEM-06-005 | Crash/recovery | create/update/delete在ledger prepare、resource或guarded tombstone commit、ledger finalize任一边界崩溃，或commit成功但response丢失 | retry先读同一ledger；prepared只重放exact phase，proven commit后finalize原receipt；unknown/corrupt不猜结果、不新建revision |
| BEH-ITEM-06-006 | Concurrency | two updates same expectedRevision | one success；loser safe current revision/conflict；no last-write-wins |
| BEH-ITEM-06-007 | Frozen delete | resource updated/deleted after Run freeze；active reference add/remove与deny-delete竞争；Contract-declared no-active kind delete/restart | exact registration policy yields preserve/revoke/deny；active relation的reference truth与tombstone共用领域线性化点，add先赢则delete in-use、delete先赢则add tombstoned；no-active factory固定guard revision/count为0并只提交target row，restart按同declaration/target产生同digest；`RESOURCE_REVOKED`只在下一次未dispatch frozen use；无runtime choice/latest switch或cross-record安全声明 |
| BEH-ITEM-06-008 | Attachment / restart | full descriptor attach→resolve-use-lease→detach，或definition restored但callback未reattach | 每Runtime instance只有一个process-local slot owner；same callback exact retry返回原receipt，different callback为duplicate，version/fingerprint drift为mismatch；已发lease不被后续detach撤销，detach先赢则resolve missing；restart registry为空，Admin inspect/list正常，full-descriptor exact reattach前execution `ATTACHMENT_MISSING`；callback/lease从不持久化 |
| BEH-ITEM-06-009 | Cursor consistency | page间mutation；raw页含tombstone或filter造成sparse/empty；cursor被改owner/kind/filter/query/stored-record codec/window、tamper、restart、顺序或并发replay | Host immutable raw window始终按`(id code-unit,revision numeric)`继续；tombstone只在当前页跳过，sparse/empty page在`nextCursor`存在时仍可继续；非法/重放token为`CURSOR_INVALID`；ITEM-06无第二cursor/cache或cross-owner/live-row injection |
| BEH-ITEM-06-010 | Redaction | definition has auth ref/prompt/body/private metadata，filter/cursor 含 caller text | list 只含 domain allowlist summary + Host snapshot digest/opaque cursor；error/tombstone 只含 fingerprint/safe ref；未命中 definition、filter/cursor 原文、owner 不进入 page/error/log |
| BEH-ITEM-06-011 | Single owner | Admin、Agent Tool、ITEM-30 migration/compat mutate same resource | all call same domain application service/CAS；architecture gate rejects bypass repository |
| BEH-ITEM-06-012 | Mock/domain parity | each of 14 resource kinds runs kit；delivery/UI-control run negative registration assertion | 14个domain-owned factory必须当次返回`production_adapter/domainMatrixEligible=true`完整result；scripted/手填/partial/stale evidence不能进入matrix；MemoryHost与production Host各自唯一拥有cursor/window且七项Host claim仍exact excluded；N/A不产生registry writer |
| BEH-ITEM-06-013 | AppData/product boundary | ITEM-27 registers collection and four consumers use product data | only collection definition enters Admin; records/product entities stay ITEM-27/App owner |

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
| `tombstone-policy` | registration-fixed capability/policy；exact/foreign/stale/deleted refs；valid/invalid no-active declaration | enabled/disabled唯一delete verdict；同registration只验证其fixed policy；accepted no-active factory只证明target-row commit；same-owner tombstone get/use结果与Contract exact | runner覆盖policy/capability、public/runtime declaration、global reference index、no-active factory用于已有active relation、mock声称cross-record atomicity |
| `query-window-cursor` | all/none/primary filters，sparse/empty raw page，changed query/replay cursor | summary allowlist与raw order exact；one Store page；sparse/empty continuation保留Host cursor；invalid cursor稳定映射 | kit签发/解析/cache cursor、overscan、声称token不可伪造/single-use/restart已由kit证明 |
| `frozen-resolution` | exact freeze/replay/stale/disabled与registration policy的pre-dispatch use | receipt exact且immutable；不silent latest；preserve/revoke/deny使用结果遵循accepted CTR-005；same key replay不重复read/Clock | 第二frozen registry、scripted compare-and-commit冒充Host transaction、旧decision绕过dispatch guard |
| `attachment-lifecycle-restart` | descriptor capability存在时，attach/retry/duplicate/mismatch/lease/detach/restart | 只调用adapter返回的唯一production registry；restart durable definition仍可inspect但callback missing；exact reattach后new receipt | kit/fixture第二callback Map或lease owner、callback persistence、scripted double成为domain pass |

Production result固定`domainMatrixEligible=true`但仍携带七项exact Host-only exclusions；scripted self-test固定`false`、只通过`CTR-ITEM-06-007`且`passedBehaviorIds=[]`。descriptor缺optional `attachment` 时只跑absence negative assertion；不得为凑case创建registry。Host identity authenticity、跨进程mutation durability、cursor密码学/重放/restart、reference transaction、multi-resource freeze transaction、dispatch-fence guard、OS sandbox/secret enforcement始终由各source owner另行证明。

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

## Executable attachment / lease matrix

| Case | Linearization winner | Exact observable result | Durable/process fact |
|---|---|---|---|
| first attach | new attachment generation | frozen receipt；slot保存full descriptor + opaque callback | 只在当前registry memory；callback不进digest/codec/log |
| same descriptor + same callback retry | existing slot | 返回原byte-equivalent receipt；generation不增加 | 没有第二receipt cache |
| same descriptor + different callback | existing slot | `ATTACHMENT_DUPLICATE`；不替换callback | 原slot不变 |
| same exact ref/key + version或fingerprint drift | existing slot | `ATTACHMENT_MISMATCH`；不silent replace | 原slot不变 |
| resolve vs detach，resolve先 | use lease issuance | resolve返回old generation lease；detach随后删除slot；issued lease仍供当前pre-dispatch call使用 | 无lease Map/持久化；后续resolve missing |
| resolve vs detach，detach先 | detach | detach删除slot；resolve `ATTACHMENT_MISSING` | 已删除slot不生成detached tombstone |
| detach→same descriptor reattach→old detach | new attach generation | reattach receipt不同；old expected receipt digest为`ATTACHMENT_MISMATCH`，不能删new slot | receipt guard关闭ABA |
| process restart | registry recreation | definition/frozen descriptor仍可inspect；resolve missing直到exact reattach | oldcallback/receipt/lease不恢复 |

attachment方法无I/O且同步；validation后slot set、lease sequence allocation或slot delete就是唯一线性化点。invalid/missing/mismatch/duplicate均不消耗generation/lease sequence，不读取其他slot，不回显descriptor text、callback、runtime ID或raw cause。callback invocation、dispatch fence、effect receipt与reconciliation不属于registry；consumer只能在既有ITEM-04/10 pre-dispatch流程持有lease。

## 实现期 failure 与 handoff 行为

- Reducer/type/query Action failure has no data effect；mutation outcome only from typed stored-record revision + shared mutation ledger。首次ledger prepare冻结create/update Clock+live record或delete tombstone+reference guard及phase key；恢复不得重新取时、运行patch、重选policy或读取另一guard。
- committed tombstone/revision is immutable and not rolled back；compensation is a new explicit revision where domain permits，never history rewrite。
- attachment registration is process-local；只有full descriptor + same callback identity attach可safe retry。resolve只发当前process use lease，detach以current receipt digest防ABA且不追溯撤销已发lease；callback effects在registry外，不能在此重放。
- domain matrix row is not pass until exact CTR/delete policy/production+Mock evidence all present；partial aggregate remains failed。
- new kind/policy/error、generic public JSON、cross-owner API or repository bypass triggers contract review and stops execution。
- Handoff must include model-based seeds、delete matrix、14 domain rows、2 N/A assertions、write-owner graph、API diff、applicable Git/CI results、无未决问题; reviewer rejects otherwise。
