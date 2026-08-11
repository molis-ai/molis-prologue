# WO-ITEM-03-021 技术任务书

> 本页已完成逐任务技术审计，但 immutable Usage receipt、ITEM-04 terminal membership、Runtime-owner query projection 与 P1 public source 尚未形成 accepted fixed point。第 4～8 节是供唯一 source owner 上收的完整目标设计；不授权执行者先写 query Application、第二索引、cursor wrapper、fixture 或空实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-021` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / CTR-ITEM-03-012 target `1` / `UsageQueryProjectionPortV1` target `1` / FX-ITEM-03-015 target `1` |

## 0. 当前裁决与 exact blockers

**不可开始开发。** ACT-021 不是对 ACT-013 的 append-only receipt Store 做一次 `list()`。P0 canonical Usage truth 由 ITEM-03 immutable receipt owner持有；“某 receipt 已被哪个 terminal Attempt 接受”只由 ITEM-04 Operation/Attempt owner裁决。P1 query只能读取二者的已验证交集，不能把 append 成功但 terminal CAS 尚未绑定的 orphan、foreign owner、stale revision或digest不一致的row展示为可计量事实。

目标固定点采用一个窄的只读 consumer Port：ITEM-04 terminal membership owner与ITEM-03 exact receipt reader在production composition中共同实现 `UsageQueryProjectionPortV1`；ACT-021只做closed input validation、canonical query identity、source output validation和public projection。Port内部可以由accepted Host/domain projection实现，但不能给ACT-021 repository/Store/journal writer，也不能创建第二 canonical Usage entity。cursor/snapshot仍由真实 projection/Host owner唯一签发与消费，Application不解析、重签、缓存或silent reopen。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-021-01` | 直接前置ACT-013仍为`incomplete / blocked`；`UsageReceiptV1`、exact read、receipt digest、recorded terminal time和one-Attempt identity均未accepted | ITEM-03 ACT-013 / CTR-ITEM-03-005 | 先accepted WO013第5节或byte-equivalent immutable receipt Contract、codec、append-once/exact-get source与fixture；ACT-021只type-import其类型和reader |
| `BLOCK-03-021-02` | WO013当前存在“receipt先append才能传给settle”与“未terminal-bind receipt不得进入query”的crash window，且accepted reconciliation顺序不存在 | ITEM-03 ACT-013 + ITEM-04 WO04-004 | 冻结prepare/append/terminal-bind/reconcile顺序与每个fence的durable outcome；只有accepted terminal binding可见，orphan永不可见且可安全清理/对账 |
| `BLOCK-03-021-03` | ITEM-04 `AttemptSnapshot.usageReceiptRefs`没有Attempt/Operation revision、terminal fingerprint、receipt digest或binding digest，无法证明ref属于accepted terminal CAS | ITEM-04 Operation/Attempt Contract owner | terminal snapshot/receipt增加exact revision/fingerprint和每个usage ref digest binding，或提供byte-equivalent verified terminal membership projection；不能由ACT-021从ref存在性猜terminal |
| `BLOCK-03-021-04` | ITEM-04现有query按Session/Operation工作，没有Runtime-owner范围、跨Session稳定排序的terminal Usage membership query source | ITEM-04 terminal projection owner + ITEM-02 Host projection primitive owner | accepted `UsageQueryProjectionPortV1` production source，owner由Runtime注入，跨Session只返回terminal-bound receipt交集；source不暴露Operation repository、journal或owner token |
| `BLOCK-03-021-05` | AtomicStore只按opaque `(kind,id,revision)`返回single-use raw window，不能按receipt的time/model/provider字段过滤；Application自行多页扫描/缓存会成为第二cursor owner | ITEM-02 AtomicStore + ITEM-04/03 projection composition owner | source Port本身提供domain-filtered stable page/summary；ACT-021每次public调用恰好调用一次对应source方法，不解析raw Store page、不为填满页面跨window扫描 |
| `BLOCK-03-021-06` | current `UsageReceipt`缺`recordedAtMs`、clock fingerprint、terminal fingerprint、resolution/receipt digest和closed cost union，无法实现可信time filter与aggregate | ITEM-03 CTR-ITEM-03-005 / ACT-013 | accepted WO013 `UsageReceiptV1`或byte-equivalent source；time只能用terminal-frozen `recordedAtMs`，不能读取query Clock或current Model/pricing重写历史 |
| `BLOCK-03-021-07` | current `UsageQuery/UsageSummary/UsageApi`没有schema version、query/page/summary digest、snapshot binding、closed exact field grammar或cancellation control | ITEM-03 CTR-ITEM-03-012 | 上收第5.1～5.4节closed `*V1` schema与preimages；禁止以current structural interfaces直接实现 |
| `BLOCK-03-021-08` | U-01要求“明细/趋势”，但current `UsageSummaryQuery`没有bucket输入，`UsageSummary`没有trend buckets | ITEM-03 requirements mapping + CTR-ITEM-03-012 | 接受第5.1节optional fixed `bucketMs`与`UsageTrendBucketV1`，或由产品owner明确把U-01降为明细+总计；在未裁决前不能宣称关闭U-01 |
| `BLOCK-03-021-09` | current summary有`reportedCostMicros`，但WO013目标cost只允许`estimated | unknown`；reported是token provenance，不是provider-reported billing cost | ITEM-03 CTR-ITEM-03-005/012 | 接受第5.1节：token provenance分别计数，cost只累计`estimatedCostMicros`并保留`unknownCostCount`；不得把reported token receipt记为reported cost |
| `BLOCK-03-021-10` | receipt token/cost/count aggregate可能超过JS safe integer；current count是number且未定义overflow/decimal codec | ITEM-03 CTR-ITEM-03-012 | public totals/counts固定`bigint`，Port/wire fixture使用canonical unsigned decimal text；非法、负数或超bound source值fail closed |
| `BLOCK-03-021-11` | cursor owner、query binding、snapshot window、single-use、response-loss、restart失效和concurrent append语义未冻结 | ITEM-02 Host cursor owner + ITEM-03 query Contract owner | 接受第4.4/5.3节：opaque source token、single-use、bind owner/query/source schema/snapshot；loss/restart后显式`CURSOR_INVALID`且调用者从无cursor开新window，绝不silent reopen旧snapshot |
| `BLOCK-03-021-12` | source没有规则排除foreign owner、orphan、nonterminal/unknown Attempt、binding digest mismatch、receipt codec corrupt与重复Attempt receipt | ITEM-04 terminal membership + ITEM-03 receipt source | accepted membership/read join invariant和error mapping；每个Attempt identity最多一个canonical receipt，任何矛盾都fail closed而非skip |
| `BLOCK-03-021-13` | current三文件Plan没有Domain schema和Port source文件；把public types、preimage、source interface都塞进Application违反owner/单一职责 | ITEM-03 ACT-021 Plan/Contract owner | allowlist上收为第6.5节exact五文件；若坚持三文件，必须先指定这些declaration的existing唯一source并证明无duplicate，不能由执行者临时内联 |
| `BLOCK-03-021-14` | `UsageQueryProjectionPortV1`没有production acquisition/composition seam；P1 Runtime facade也未accepted | ITEM-02 Runtime composition + ITEM-03 ACT-020/021 | same Model module注入唯一read-only Port，ACT-020只取得accepted `UsageQueryApiV1`；capability missing稳定`USAGE_UNAVAILABLE`且P0 facade不变 |
| `BLOCK-03-021-15` | WO020 usage consumer manifest只有page/summary候选，未包含trend bucket和本WO最终error/source digest；两WO不能同时是source owner | ITEM-03 ACT-020/021 | ACT-021先accepted全部public declarations；ACT-020随后只type-re-export byte-identical source并更新P1 bundle manifest，不复制type或改query行为 |
| `BLOCK-03-021-16` | `ModelDomainError`只有三项query code，尚未说明source corruption/terminal contradiction是否映射`USAGE_UNAVAILABLE`或`RECONCILIATION_REQUIRED` | ITEM-03 public error owner | 接受第5.4节closed mapping：public input→`USAGE_QUERY_INVALID`，cursor→`CURSOR_INVALID`，capability/transient→`USAGE_UNAVAILABLE`，durable contradiction→existing `RECONCILIATION_REQUIRED` |
| `BLOCK-03-021-17` | summary source如何在同一immutable snapshot内聚合、如何处理cancel/timeout/partial结果未定义 | ITEM-03 query source Contract + ITEM-02/04 projection owner | source `summarize`必须一次返回完整snapshot-bound result或失败；cancel/timeout不返回partial、不消费额外public cursor、不写receipt/Attempt/budget |
| `BLOCK-03-021-18` | query filter half-open边界、provider/model normalization、sort/tie-break、bucket alignment和max bucket数未冻结 | ITEM-03 CTR-ITEM-03-012 | 接受第4.2/5.1节exact validation、`[fromMs,toMs)`、code-unit/exact ref比较、fixed sort和最多1024 buckets |
| `BLOCK-03-021-19` | FX-ITEM-03-015只有一句目标，没有terminal/orphan/source snapshot、preimage、aggregate、loss/restart、race或independent oracle | ITEM-03 ACT-021 Plan | 接受第7.1节exact 84-case fixture和independent reducer/digest oracle；不能由candidate implementation生成expected |
| `BLOCK-03-021-20` | scripted Port只能证明Application Contract，不能证明Host snapshot/cursor unforgeability、terminal transaction或restart durability | ITEM-02/04 production source owners | source owners另交真实Host/transaction/restart tests；本WO TestKit declaration固定projection truth为scripted、durability/security evidence为none |
| `BLOCK-03-021-21` | Plan只列WO02-003/ACT013，没有真实WO04-004 terminal membership、ACT020 public consumer和production projection source依赖 | ITEM-03 Plan dependency owner | 上收真实dependency DAG与source SHA；design可在Contract闭合后ready，execution只在全部真实predecessor accepted后ready |
| `BLOCK-03-021-22` | 没有规则禁止query写Usage/Attempt/Budget、读取current pricing、用analytics/ITEM-24 projection作canonical truth或在cursor drift后fallback live query | ITEM-03 ACT-021 / architecture owner | 接受第6.4～6.5节zero-write/call-count/denylist；任一需要writer、telemetry projection或current Model lookup即`contract_review_required` |

解锁顺序：先关闭`01/02/03/06/12`的canonical receipt与terminal binding；再由ITEM-02/04/03关闭`04/05/11/14/17/20`的production projection与Runtime acquisition；然后上收`07～10/13/15/16/18/19/21/22`的public schema、source manifest、fixture与scope。二十二项全部accepted前，设计状态不能改为`ready`；真实前置accepted前，执行状态不能改为`ready`。

## 1. 功能与目标

### 1.1 用户结果

本任务目标交付 P1 **Usage detail + aggregate/trend read API**：

- App可按Runtime owner、半开时间范围、exact Model revision和stable providerId读取immutable terminal-bound Usage receipts。
- list第一页建立immutable snapshot；continuation只沿source cursor继续同一window。并发新增receipt不进入旧window，不导致重复、跳行或顺序漂移。
- summarize在单一snapshot内返回token provenance、known token totals、estimated cost、unknown计数，以及可选的fixed time buckets；unknown永不当0。
- query失败、cancel、timeout、cursor loss、restart或source corruption不会修改receipt、Operation/Attempt、UsageBudget、event或Model。
- P1 public facade只从ACT-021 accepted source取得`UsageQueryApiV1`；P0仍只append/exact-read receipt且不export query。

覆盖`U-01`、`CTR-ITEM-03-012`、`BEH-ITEM-03-010`、`BEH-ITEM-03-020`。它不成为M2/M8 P0前置。

### 1.2 明确非目标

- 不创建、修改、删除、补写或清理 Usage receipt；不回写 Attempt 的 usage refs、terminal fingerprint或Operation状态。
- 不实现商业billing、invoice、credit、tax、subscription、quota购买、产品analytics entity、dashboard DTO或UI chart配置。
- 不读取current Model、credential、provider attachment、pricing table或Clock来修订历史receipt；receipt的model/provider/time/cost均冻结。
- 不从P0 receipt Store直接list raw rows，不读取AtomicStore handle/SQL/path/key，不签发/解析/包装第二cursor。
- 不把ITEM-24 telemetry/audit projection、canonical events或AppData当canonical Usage truth；不能因为projection lag而猜terminal membership。
- 不为稀疏page跨多个Host window自动扫描，不缓存候选row，不用Map/WeakMap/Set建立process-local query index。
- 不按model name/provider brand解析latest，不接受owner/principal/session作为public input，不返回secret、prompt、response、endpoint、header、raw cause或绝对路径。
- 不修改P0 public facade、ACT-013 receipt reducer、ACT-017 budget、ITEM-04 Operation repository、ITEM-02 Host或ACT-020 P1 barrel。
- 不写Rust/Cargo/Tauri/ACL/manifest；production projection需要native gate时由真实source WO交付。

## 2. 必要背景与系统边界

### 2.1 三种事实必须分开

1. `UsageReceiptV1`是ITEM-03 P0 canonical计量事实：immutable、exact ref、一个Attempt identity最多一个receipt。
2. terminal membership是ITEM-04 canonical Operation/Attempt事实：只有settle/reconcile已接受并绑定receipt ref+digest的Attempt才可查询。
3. `UsageQueryPageV1/UsageSummaryV1`是ITEM-03 P1只读projection：可丢弃、可重建，不授权任何mutation。

query projection不是第三个Usage truth。若receipt存在但terminal binding缺失，它是orphan；若binding存在但exact receipt缺失/损坏，它是durable contradiction。前者不可见，后者fail closed进入reconciliation，均不能被当作零或silent skip。

### 2.2 唯一 owner 与依赖方向

| 事实/模块 | 唯一owner | ACT-021允许行为 |
|---|---|---|
| Runtime identity/owner注入 | ITEM-02 Runtime | 只消费已绑定的private source Port；public input无owner |
| Atomic snapshot/cursor primitive | ITEM-02 Host/AtomicStore | 只接受opaque结果；不decode/mint/cache/replay token |
| Operation/Attempt terminal membership | ITEM-04 | 只消费verified projection；不读repository或写Attempt |
| Usage receipt/schema/digest/exact read | ITEM-03 ACT-013 | type-import + read immutable exact receipt；不append |
| Usage query validation/aggregate public semantics | ITEM-03 ACT-021 | 唯一Application/public source owner |
| P1 facade re-export/acquisition | ITEM-03 ACT-020 + ITEM-01 package owner | 只重导出accepted ACT-021 surface |
| App chart/UI/retention/analytics | App/ITEM-27/24 | 消费page/summary；不回写domain |

### 2.3 Contract六要素

| Surface | Input | Output | Stable errors | Mock/test double | Consumer/version |
|---|---|---|---|---|---|
| `UsageQueryApiV1.list` | closed owner-injected time/model/provider/limit/cursor + optional signal | immutable snapshot-bound `UsageQueryPageV1` | query invalid/cursor invalid/unavailable/reconciliation | scripted `UsageQueryProjectionPortV1`；不证明Host cursor/transaction | native App、analytics adapter、diagnostic；schema1 |
| `UsageQueryApiV1.summarize` | same filter + optional bucket + signal；无limit/cursor | complete aggregate/trend for one snapshot | same except cursor only source-internal impossible | scripted source + independent aggregate oracle | native App、analytics adapter；schema1 |
| `UsageQueryProjectionPortV1` | normalized private owner-bound query | verified terminal-bound rows or complete aggregate | typed source invalid/cursor/unavailable/contradiction | closed scripted Port | Runtime composition；port1 |

Breaking：field/discriminant/sort/time boundary/bucket alignment/query preimage/cursor binding/source owner/error meaning变化，或允许query写canonical state。Additive：新filter/aggregate需新schema/minor和fixture/API review；不能原地改变schema1 digest。

## 3. 架构位置与调用链

### 3.1 唯一生产调用链

```text
App / analytics adapter
→ P1 Model facade.modelUsage
→ UsageQueryApiV1 (ACT-021 application)
→ local closed validation + canonical queryDigest
→ UsageQueryProjectionPortV1 (Runtime-injected, read-only)
→ ITEM-04 verified terminal membership ∩ ACT-013 exact immutable receipt reader
→ ITEM-02/Host-owned snapshot window + opaque cursor
→ verified source page/summary
→ ACT-021 output invariant validation + freeze/copy
→ UsageQueryPageV1 | UsageSummaryV1
```

所有路径的write count固定为0：`usageAppend=0, operationWrite=0, attemptWrite=0, budgetWrite=0, eventAppend=0, modelRead=0, pricingRead=0, clockRead=0`。

### 3.2 模块职责

| 文件 | 唯一职责 | 明确禁止 |
|---|---|---|
| `model/domain/usage-query.ts` | closed public/internal value schemas、validators、canonical bytes/digests、aggregate/bucket pure reducer | I/O、Store、Clock、cursor、receipt append |
| `model/ports/usage-query-projection.ts` | read-only source input/output/error Contract；production/Test double共享 | repository handle、writer、owner input公开、Host claim |
| `model/application/query-usage.ts` | copy→validate→digest→source call→verify→project/freeze；两个method | raw Store scan、多页fill、cache、retry、pricing/model lookup |
| `usage-query-v1.json` | hand-authored closed safe fixture与literal digest vectors | product/user/secret/raw cursor/path |
| `usage-query.test.ts` | independent oracle、Port call-count、behavior/error/scope tests | candidate生成expected、snapshot update、真实network/key |

### 3.3 production source边界

`UsageQueryProjectionPortV1`是ACT-021拥有的consumer Port declaration，不等于ACT-021拥有projection persistence。production implementation由Runtime composition把ITEM-04 terminal membership和ACT-013 exact reader组合起来；该implementation必须有自己的accepted source文件与Host/transaction gates。ACT-021不能以scripted Port存在为理由宣称production ready。

source可内部持有rebuildable index，但该index必须满足：

- 唯一writer是ITEM-04 terminal commit/reconciliation transaction的projection step，或byte-equivalent原子source；
- row只复制query所需的safe immutable keys/ref/digest，不成为public entity，不支持update/delete；
- canonical truth仍是terminal Attempt binding + UsageReceiptV1，index可从二者重建；
- projection lag显式unavailable/degraded，不能返回partial并伪装complete；
- writer/source schema、rebuild checkpoint和crash fence由上游WO验收，不在本WO猜实现。

### 3.4 public与source关系

Application不信任source object identity。它必须复验schema、owner-free safe output、queryDigest/snapshotDigest/pageDigest/summaryDigest、排序、receipt digest、filter membership、duplicate refs、aggregate/bucket invariants，然后fresh copy + deep freeze。任何source违约都映射`RECONCILIATION_REQUIRED`，不能skip坏row返回“部分成功”。

## 4. 技术逻辑

### 4.1 list控制顺序与调用次数

1. 同步检查input是exact plain closed object；copy `fromMs/toMs/modelRef/providerId/limit/cursor`，`signal`只作process control且不进digest。
2. 校验`fromMs/toMs`为safe integer、`0 <= fromMs < toMs <= Number.MAX_SAFE_INTEGER`；Model ref用accepted ExactRef validator；providerId为1～64 UTF-8 bytes、全部字符只属于`[a-z0-9._-]`且首尾字符属于`[a-z0-9]`；limit整数1～200；cursor存在时1～4096 UTF-8 bytes、无C0/DEL，不trim/decode。
3. 输入多余key、accessor/proxy throw、mutable alias、foreign ref、`cursor: undefined`显式存在或abort已触发均在source call前稳定拒绝。`signal.aborted`映射`USAGE_UNAVAILABLE(reason=query_cancelled)`，不是input error。
4. canonicalize normalized filter；复算`queryDigest`。limit、cursor和signal不进入query identity；cursor由source另绑定same query。
5. 恰好调用一次`projection.list`。不自动retry、不开第二window、不为填满limit扫描第二source page。
6. 校验source page schema/digest；每个receipt必须owner matched、terminal-bound、digest exact、满足time/model/provider filter并按fixed tuple严格递增；refs不得重复。
7. `nextCursor`只能原样copy到public page；Application不记录其消费状态、不解码、不把source cursor换成本地token。
8. 复算public `pageDigest`，fresh copy/freeze page/items后返回。所有write和非source read仍为0。

### 4.2 filter、排序与时间语义

- 时间范围固定半开`[fromMs,toMs)`，只比较receipt的terminal-frozen `recordedAtMs`。
- Model filter按exact `kind/id/revision`全等；不匹配同id新revision，不解析latest或purpose。
- providerId按validated exact code-unit string全等；不lowercase/alias/品牌推断。
- fixed sort tuple为`(recordedAtMs ASC, receiptRef.id UTF-16 code-unit ASC, receiptRef.revision numeric ASC)`；sort rule ID=`usage-recorded-at-ref-v1`。
- 同一Attempt最多一个receipt；同ref或同`attemptRef + terminalFingerprint`重复是source contradiction。
- terminal在旧snapshot建立后才绑定，即使其`recordedAtMs`早于旧rows，也不进入旧snapshot；新无cursor查询可见。

### 4.3 summarize/trend控制顺序

1. 复用list filter validation，但input不允许`limit/cursor`；optional `bucketMs`只允许`60000 | 300000 | 3600000 | 86400000`。
2. 若有bucket，`ceil((toMs-fromMs)/bucketMs) <= 1024`；bucket从`fromMs`对齐，区间为`[fromMs+i*bucketMs, min(toMs,...))`，无本地时区/DST/epoch rounding。
3. 复算不含signal的summary query digest，恰好调用一次`projection.summarize`；source必须在一个snapshot内给完整结果，不能返回partial/cursor。
4. 校验all totals为nonnegative bigint；`receiptCount = reportedTokenReceiptCount + estimatedTokenReceiptCount + unknownTokenReceiptCount`，`unknownCostCount <= receiptCount`。
5. `inputTokensTotal/outputTokensTotal`只累计reported/estimated且非null的值；unknown不加0。`estimatedCostMicros`只累计`cost.status=estimated`；unknown cost只增加count。
6. 有bucket时每个receipt恰属一个bucket，bucket顺序/边界exact；各bucketaggregate之和逐字段等于top-level。无bucket时`buckets=[]`。
7. 复算每个bucket digest和summary digest；fresh copy/deep freeze后返回。任何overflow、NaN、number/bigint混淆或不一致fail closed。

### 4.4 cursor、snapshot与response loss

- source/Host是cursor唯一owner；token是opaque、single-use，绑定Runtime owner namespace、queryDigest、source schema/digest、sort rule、snapshotDigest和raw continuation position。
- 同一snapshot内并发receipt append/terminal bind不改变membership、bytes、sort或snapshotDigest。
- token tamper、foreign owner、different filter、different codec/source version、重复消费、过期、process/Host restart后使用均返回`CURSOR_INVALID`；Application不fallback。
- source已消费token但response丢失时，caller无法证明结果；同token重试仍`CURSOR_INVALID`。caller只能显式从无cursor开始新window，结果可包含新增receipt，必须有新snapshotDigest。
- source在消费token前cancel/timeout也不授权Application假定token仍可用；safe rule同样是丢弃token并显式开新window。
- 第一页response丢失没有durable side effect；重复无cursor请求允许建立新snapshot，不承诺byte-equal。若期间无membership变化，source可以返回同snapshot但不能由Application缓存保证。

### 4.5 idempotency、CAS与并发

- query是read-only，不接收idempotencyKey、不创建ledger row；重复是否相同只由snapshot/cursor语义决定。
- Application无CAS/lease/mutation queue，因为它没有mutation。terminal binding/index publish的CAS归ITEM-04/source owner。
- 两个第一页查询可有不同snapshot；每个独立稳定。两个consumer不能共享同一single-use cursor；一个winner，另一个`CURSOR_INVALID`。
- receipt append与terminal bind分离时：append-only orphan不可见；terminal bind winner后只在之后建立的新snapshot可见；binding loser/contradiction不可见并进入上游reconcile。
- receipt内容immutable；query期间Model/credential/provider/pricing变化不影响旧receipt、filter或summary。
- Budget evaluation与query并发互不写入；二者只读同canonical receipt，但Budget的reservation/authorization不由query结果驱动。

### 4.6 crash、restart与recovery

| fence/schedule | 可观察结果 | 恢复边界 |
|---|---|---|
| validation前/中crash | source calls0、writes0 | caller重发完整input |
| source call前cancel | stable unavailable/cancelled、source calls0 | 无cursor input可重发；有cursor丢弃 |
| source snapshot打开前crash | 无public结果、writes0 | 新无cursorquery |
| cursor消费后/Application返回前crash | 结果未知、writes0 | 不重用cursor；显式新window |
| source返回malformed后crash | reconciliation error或无响应、writes0 | source owner修复/重建；不skip |
| summary scan/source中断 | 无partial summary、writes0 | 新summary请求打开新snapshot |
| Runtime restart | 旧facade失效，旧cursor invalid | 新Runtime取得新Port；receipt/terminal truth保留 |
| projection checkpoint lag/corrupt | `USAGE_UNAVAILABLE`或`RECONCILIATION_REQUIRED`，items0 | 由source owner rebuild/reconcile；ACT-021不修复 |

没有rollback步骤：本WO不写durable state。source terminal/index transaction的rollback/roll-forward归其上游WO；若outcome未知，不得自动append receipt、settle Attempt或重建索引。

### 4.7 canonical preimages

`FRAME(bytes)`固定4-byte unsigned big-endian length + exact bytes；all strings UTF-8，integer用无前导零ASCII decimal，absent用single byte `0x00`，present为`0x01 || FRAME(value)`；ExactRef复用唯一owner canonical codec。

```text
usage-query-filter-v1 =
  "prologue-usage-query-filter-v1\0"
  || U64(fromMs) || U64(toMs)
  || OPTIONAL(FRAME(exactModelRefBytes))
  || OPTIONAL(FRAME(UTF8(providerId)))
  || FRAME(UTF8("usage-recorded-at-ref-v1"))

queryDigest = SHA256(usage-query-filter-v1)

usage-summary-query-v1 =
  "prologue-usage-summary-query-v1\0"
  || FRAME(usage-query-filter-v1)
  || OPTIONAL(U64(bucketMs))

pageDigest = SHA256(
  "prologue-usage-query-page-v1\0"
  || FRAME(queryDigest) || FRAME(snapshotDigest)
  || U32(itemCount) || FRAME(each receiptDigest in returned order)
  || OPTIONAL(FRAME(SHA256(UTF8(nextCursor))))
)

bucketDigest = SHA256(
  "prologue-usage-trend-bucket-v1\0"
  || U64(startMs) || U64(endMs) || FRAME(canonicalAggregateBytes)
)

summaryDigest = SHA256(
  "prologue-usage-summary-v1\0"
  || FRAME(summaryQueryDigest) || FRAME(snapshotDigest)
  || FRAME(canonicalTopLevelAggregateBytes)
  || U32(bucketCount) || FRAME(each bucketDigest in order)
)
```

source snapshot digest必须另绑定private owner namespace、terminal projection schema/digest、receipt codec/digest和完整immutable membership；private owner bytes/cursor bytes不进入public error/log/fixture。canonical算法或source binding变化须新schema，不能现场重签fixture。

## 5. Contract

### 5.1 target public schema（待上收CTR-ITEM-03-012）

```ts
export interface UsageQueryV1 {
  readonly schemaVersion: 1;
  readonly fromMs: number;
  /** Exclusive upper bound. */
  readonly toMs: number;
  readonly modelRef?: ExactRef<"model">;
  readonly providerId?: string;
  readonly limit: number;
  readonly cursor?: string;
  readonly signal?: AbortSignal;
}

export interface UsageSummaryQueryV1 {
  readonly schemaVersion: 1;
  readonly fromMs: number;
  /** Exclusive upper bound. */
  readonly toMs: number;
  readonly modelRef?: ExactRef<"model">;
  readonly providerId?: string;
  readonly bucketMs?: 60_000 | 300_000 | 3_600_000 | 86_400_000;
  readonly signal?: AbortSignal;
}

export interface UsageAggregateV1 {
  readonly receiptCount: bigint;
  readonly reportedTokenReceiptCount: bigint;
  readonly estimatedTokenReceiptCount: bigint;
  readonly unknownTokenReceiptCount: bigint;
  readonly inputTokensTotal: bigint;
  readonly outputTokensTotal: bigint;
  readonly estimatedCostMicros: bigint;
  readonly unknownCostCount: bigint;
}

export interface UsageTrendBucketV1 extends UsageAggregateV1 {
  readonly schemaVersion: 1;
  readonly startMs: number;
  readonly endMs: number;
  readonly bucketDigest: `sha256:${string}`;
}

export interface UsageQueryPageV1 {
  readonly schemaVersion: 1;
  readonly items: readonly UsageReceiptV1[];
  readonly nextCursor?: string;
  readonly queryDigest: `sha256:${string}`;
  readonly snapshotDigest: `sha256:${string}`;
  readonly pageDigest: `sha256:${string}`;
}

export interface UsageSummaryV1 extends UsageAggregateV1 {
  readonly schemaVersion: 1;
  readonly buckets: readonly UsageTrendBucketV1[];
  readonly queryDigest: `sha256:${string}`;
  readonly snapshotDigest: `sha256:${string}`;
  readonly summaryDigest: `sha256:${string}`;
}

export interface UsageQueryApiV1 {
  list(input: Readonly<UsageQueryV1>): Promise<Readonly<UsageQueryPageV1>>;
  summarize(input: Readonly<UsageSummaryQueryV1>): Promise<Readonly<UsageSummaryV1>>;
}
```

`UsageReceiptV1`、`ExactRef`和digest brand只从accepted唯一source type-import，不在本WO复制。public output不返回owner、terminal binding row、source revision、query plan、raw cursor position或pricing snapshot body。

### 5.2 target source Port（待production owner accepted）

```ts
export interface NormalizedUsageListQueryV1 {
  readonly schemaVersion: 1;
  readonly fromMs: number;
  readonly toMs: number;
  readonly modelRef?: ExactRef<"model">;
  readonly providerId?: string;
  readonly limit: number;
  readonly cursor?: string;
  readonly queryDigest: `sha256:${string}`;
  readonly signal?: AbortSignal;
}

export interface NormalizedUsageSummaryQueryV1 {
  readonly schemaVersion: 1;
  readonly fromMs: number;
  readonly toMs: number;
  readonly modelRef?: ExactRef<"model">;
  readonly providerId?: string;
  readonly bucketMs?: 60_000 | 300_000 | 3_600_000 | 86_400_000;
  readonly queryDigest: `sha256:${string}`;
  readonly signal?: AbortSignal;
}

export interface UsageQueryProjectionPortV1 {
  list(input: Readonly<NormalizedUsageListQueryV1>):
    Promise<Readonly<UsageQueryPageV1>>;
  summarize(input: Readonly<NormalizedUsageSummaryQueryV1>):
    Promise<Readonly<UsageSummaryV1>>;
}

export declare function createUsageQueryApiV1(input: Readonly<{
  projection: UsageQueryProjectionPortV1;
}>): UsageQueryApiV1;
```

Port从Runtime closure取得owner，interface不接收owner。production Port必须验证terminal membership+receipt digest；scripted Port只可声明`implementationKind="scripted_test_double"`、`terminalBindingEvidence="scripted"`、`cursorSecurityEvidence="none"`、`durabilityEvidence="none"`，这些testing declarations不进入public API。

### 5.3 closed source output invariants

- root/items/buckets/refs全fresh copied + frozen；source/app output不能共享可变alias。
- `schemaVersion` exact 1；digest lowercase `sha256:` + 64 hex；所有object拒绝unknown key/accessor/prototype drift。
- list items `<= limit`；empty page可以带nextCursor；nextCursor absent才表示source snapshot结束。
- 所有item满足filter并严格排序；`item.receiptDigest`必须与accepted UsageReceipt codec bytes一致。
- source snapshot只含accepted terminal membership；unknown/reconciliation Attempt不属于terminal可见集合。
- summary没有partial/completeness字段；要么完整返回，要么throw closed error。
- cursor为1～4096 UTF-8 bytes、无C0/DEL；Application只opaque forward。

### 5.4 stable errors与优先级

```ts
export type UsageQueryErrorCodeV1 =
  | "USAGE_QUERY_INVALID"
  | "CURSOR_INVALID"
  | "USAGE_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";
```

错误上下文最多`code,retry,recovery,modelRef?,causeRef?`；不含filter/cursor/provider raw text、owner、receipt body、Operation state、path/stack/raw cause。

优先级固定：

1. closed object/schema/time/model/provider/limit/bucket validation → `USAGE_QUERY_INVALID`，source calls0；
2. local cursor shape/control validation → `CURSOR_INVALID`，source calls0；
3. already-aborted/capability detached/missing → `USAGE_UNAVAILABLE`，source calls0；
4. source cursor binding/tamper/replay/restart → `CURSOR_INVALID`；
5. source transient/storage timeout/cancel → `USAGE_UNAVAILABLE`；
6. terminal membership/receipt/digest/aggregate/schema contradiction → `RECONCILIATION_REQUIRED`；
7. unknown raw error不回显，safe-wrap为`USAGE_UNAVAILABLE(recovery=retry_as_new)`，不得自动retry。

Mock与production共享public codes/retry/recovery。scripted success不能证明Host cursor unforgeability、cross-process durability或terminal CAS。

### 5.5 versioning与consumer handoff

- public/source/query/fixture schema均为1；P1 SemVer additive。
- ACT-020必须只re-export ACT-021 accepted declarations；public facade property `modelUsage: UsageQueryApiV1`保持read-only/frozen。
- ITEM-01后置负责official subpath、API Report、tarball、clean consumer；本WOsource compile不等于package可用。
- consumer不可deep import Domain/Port/Application；App只持有API和immutable outputs。

## 6. 行为与边界

### 6.1 positive/boundary matrix

| Case | 输入/调度 | exact结果/call count |
|---|---|---|
| first page | valid range, no filters, limit200 | source list1；<=200 sorted terminal receipts；writes0 |
| filtered page | exact model+provider | only exact revision/provider matches；no latest/alias |
| empty sparse page | source snapshot page has no match but continuation | items[] + nextCursor；Application不scan second page |
| terminal end | final page | nextCursor absent；same snapshotDigest |
| half-open edge | receipt at from/to | from included；to excluded |
| same time tie | 3 refs same recordedAt | id code-unit then revision numeric |
| summary no bucket | valid range | buckets[]；complete top-level aggregate |
| trend | 5m bucket, truncated tail | from-aligned ordered buckets；sums equal top-level |
| unknown usage | token/cost unknown | unknown counts increment；totals unchanged |
| max bounds | limit200, bucket count1024 | accepted |
| source copies | source mutates object after resolve | public frozen copy unchanged |
| P0 coexistence | append/exact-get while P1 installed | P0 surface/digest unchanged；query write0 |

### 6.2 negative/security matrix

| Case | exact结果 |
|---|---|
| non-object/extra key/wrong schema/accessor | query invalid；source0 |
| invalid time/nonfinite/unsafe/from>=to | query invalid；source0 |
| stale/malformed model ref | query invalid；source0 |
| provider uppercase/whitespace/control/>64 | query invalid；source0 |
| limit0/201/fraction | query invalid；source0 |
| unsupported bucket/>1024 buckets | query invalid；source0 |
| cursor malformed | cursor invalid；source0 |
| cursor wrong owner/query/replayed/restart | cursor invalid；no fallback |
| orphan/nonterminal receipt from source | reconciliation；items0 |
| missing receipt/binding digest mismatch | reconciliation；items0 |
| duplicate ref/Attempt or unsorted item | reconciliation；items0 |
| summary algebra/bucket/digest mismatch | reconciliation；no partial |
| source missing/detached/timeout/cancel | usage unavailable；writes0 |
| secret/body/path/owner/raw cursor in error | leakage assertion fails |
| direct Store/Event/telemetry/model/pricing import | static deny fails |
| query tries append/settle/budget mutation | call-count test fails |

### 6.3 recovery/concurrency matrix

| Case | exact oracle |
|---|---|
| append orphan then query | invisible in all snapshots；source owner retains reconcile fact |
| terminal bind then new query | visible exactly once |
| bind after old snapshot | old continuation excludes；new first page includes |
| concurrent two first pages | each internally stable；snapshot may differ |
| two consumers same cursor | one source consumption winner；one cursor invalid |
| response loss after cursor consumption | retry same cursor invalid；explicit newwindow only |
| cancel races source resolve | one promise terminal；no partial/no writes |
| Runtime restart | old facade unusable、oldcursor invalid；new Port reads durable truth |
| receipt/model/pricing changes attempt | receipt immutable；query bytes unchanged |
| source projection lag/corrupt | unavailable/reconciliation；no silent partial/rebuild by ACT-021 |
| budget evaluation concurrent | query and budget share immutable receipt refs only；no cross-write |
| foreign Runtime same-shaped refs | not-found/cursor invalid indistinguishable；no existence leak |

### 6.4 safety、privacy与forbidden substitute

- query input/output/error/log/event不得含secret、credential token、prompt/response、raw Provider frame、endpoint、header、absolute path、owner namespace或unredacted cursor。
- providerId/modelRef是safe filter/result metadata，但error不echo caller raw provider/cursor。
- fixture只用synthetic refs/digests/times/counts；无真实用户、App内容、provider response或host path。
- 禁止`Date.now()`、random、timezone、float cost、number total、SQL、filesystem、network、timer、background worker、global cache。
- 禁止把unknown填0、把estimated写成reported、从current pricing重算、把orphan/unknown Attempt当terminal。
- 禁止catch cursor invalid后无cursor重试；这会把snapshot drift伪装成同一page。
- 禁止Scripted/Memory source宣称native durability、cursor cryptography、cross-process CAS或terminal transaction。

### 6.5 exact allowlist/denylist

目标执行只允许修改五个文件（须先由Plan accepted）：

```text
packages/sdk/src/model/domain/usage-query.ts
packages/sdk/src/model/ports/usage-query-projection.ts
packages/sdk/src/model/application/query-usage.ts
packages/sdk/test/fixtures/item-03/usage-query-v1.json
packages/sdk/test/item-03/usage-query.test.ts
```

Exact deny：ACT-013 usage receipt files、ACT-017 budget files、ACT-019/020 public/testing files、其他ITEM-03 source/test/fixture、ITEM-02/04/06/24/27 source/docs、package root/entrypoint/export manifest/API Report/dist/build/tarball、package/lock/tsconfig、Rust/Cargo/Tauri/ACL/manifest、Adeptify/CodePilot/Nexus runtime path、artifact/evidence目录。

Static/import deny：AtomicStore/StoreKey/StoredEnvelope、Operation repository/command、Attempt writer、Usage append/commit repository、UsageBudget mutation、CanonicalEventJournal writer、ITEM-24 telemetry projection、AppData、Model/pricing/Credential/Provider registry、owner/principal token、cursor signer/parser、SQL/path/fs/fetch/env/process/clock/random/timer、Map/WeakMap/Set cache、`Record<string, unknown>`、`any`、double-cast、dynamic import、deep public import、`@adeptify/*`、Nexus/UI DTO。

若实现需要production projection adapter、terminal transaction/index writer、public P1 barrel、Runtime composition或package files，立即停止并返回`contract_review_required`；不能扩大本WO allowlist。

## 7. 验收

### 7.1 `FX-ITEM-03-015` exact closed fixture

路径固定`packages/sdk/test/fixtures/item-03/usage-query-v1.json`；root keys exact：

```text
schemaVersion=1
seed
sourcePins
receipts
terminalBindings
preimageVectors
positiveCases
negativeCases
boundaryCases
recoveryCases
concurrencyCases
securityCases
```

恰好84 cases：

- 10 `preimageVectors`：filter absent/full、summary no bucket/four bucket sizes、page empty/full、bucket、summary；literal canonical hex + SHA-256。
- 16 `positiveCases`：all/model/provider/both filters四项；first/continuation/final/empty四项；half-open、tie sort、mixed provenance、summary各一项；four trend sizes四项。
- 18 `negativeCases`：root、schema、unknown key、time、model、provider、limit、bucket、local cursor九项；owner/query/replay/restart cursor四项；orphan、missing receipt、digest mismatch、duplicate-or-unsorted source、summary mismatch五项。
- 12 `boundaryCases`：0/from/to/max safe、limit1/200、provider1/64、same time revisions、empty snapshot、1024 buckets、bigint totals。
- 10 `recoveryCases`：pre-source crash、first-page loss、cursor-consumed loss、cancel-before/during、timeout、Runtime restart、projection lag/corrupt、summary interruption。
- 10 `concurrencyCases`：append-orphan/query、terminal-bind/query、old-snapshot late bind、same cursor、two first pages、budget/query、foreign owner、receipt mutation attempt、Model update、pricing update各一项。
- 8 `securityCases`：orphan exclusion、owner indistinguishability、error redaction、cursor opacity、zero writes、no direct Store/Event/telemetry、Mock claims none、fixture secret/path scan。

`receipts`固定12个synthetic `UsageReceiptV1` canonical rows，覆盖三个provenance、estimated/unknown cost、same timestamp/ref tie、two Model revisions、three providers和one orphan；`terminalBindings`固定11个accepted binding + 1 orphan + 1 corrupt alternative，仅通过case schedule选择，不能修改base expected。

每non-preimage case fields exact：`caseId,category,input,sourceSetup,schedule,expectedResult,expectedError,expectedCalls,expectedFindings`。`expectedCalls` exact fields：`projectionList,projectionSummarize,receiptRead,terminalRead,usageAppend,operationWrite,attemptWrite,budgetWrite,eventAppend,modelRead,pricingRead,clockRead`。

Independent oracle：test-only parser手写closed validation；独立stable sort/filter/reducer从fixture canonical receipt+terminal binding交集计算expected，不import candidate validators/reducer/constants；test-only framing + Node crypto复算literal preimages/digests；scripted Port按fixture返回specified source trace。禁止candidate生成expected、snapshot update、dynamic case filter、`expect.anything()`或把Mock success当Host/terminal proof。

### 7.2 assertion groups

- `ASSERT-01` exact public/source named schemas、source owner、schema1与deep freeze/copy。
- `ASSERT-02` input closed validation、half-open time、exact Model/provider、limit/bucket/cursor bounds。
- `ASSERT-03` filter/summary/page/bucket preimage independent digest parity。
- `ASSERT-04` only accepted terminal-bound receipts visible；orphan/nonterminal excluded。
- `ASSERT-05` fixed sort、sparse/empty page、single source call、opaque continuation。
- `ASSERT-06` summary provenance/cost/unknown/bigint algebra；unknown never zero。
- `ASSERT-07` trend alignment/truncated tail/1024 bound/bucket-to-total parity。
- `ASSERT-08` cursor owner/query/source/snapshot binding and no silent reopen。
- `ASSERT-09` response-loss/cancel/timeout/restart no writes/no partial。
- `ASSERT-10` concurrent append/bind/new snapshot and same-cursor one winner。
- `ASSERT-11` source malformed/corrupt/duplicate/digest drift fails closed。
- `ASSERT-12` P0 receipt/Attempt/Budget/Model/pricing/event truth unchanged。
- `ASSERT-13` Runtime owner isolation and safe error/cursor/privacy redaction。
- `ASSERT-14` scripted Port production parity at public state/error/call count，Host claims none。
- `ASSERT-15` exact five-file/import/static deny and no product/deep/Adeptify/Nexus/UI surface。
- `ASSERT-16` ACT-020/ITEM-01 handoff source digest/public export/package consumer zero drift。

### 7.3 direct validation argv

全部`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`；不得用shell glob、package script alias、aggregate test或snapshot update替代。

#### `VAL-WO-03-021-001` fixture shape/count/digest（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';import crypto from 'node:crypto';const p='packages/sdk/test/fixtures/item-03/usage-query-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const ks=['schemaVersion','seed','sourcePins','receipts','terminalBindings','preimageVectors','positiveCases','negativeCases','boundaryCases','recoveryCases','concurrencyCases','securityCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(ks)||x.schemaVersion!==1||x.receipts.length!==12||x.terminalBindings.length!==13)throw new Error('root');const gs=[['preimageVectors',10],['positiveCases',16],['negativeCases',18],['boundaryCases',12],['recoveryCases',10],['concurrencyCases',10],['securityCases',8]];let n=0;for(const [k,c] of gs){if(!Array.isArray(x[k])||x[k].length!==c)throw new Error(k);n+=c;}if(n!==84)throw new Error('count');for(const v of x.preimageVectors){if(typeof v.canonicalHex!=='string'||!/^([0-9a-f]{2})+$/.test(v.canonicalHex))throw new Error(v.caseId);const d='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.canonicalHex,'hex')).digest('hex');if(d!==v.expectedDigest)throw new Error(v.caseId);}const s=JSON.stringify(x);for(const q of ['/Users/','BEGIN PRIVATE','authorization','api-key','x-api-key','sk-'])if(s.toLowerCase().includes(q.toLowerCase()))throw new Error(q);"]
```

#### `VAL-WO-03-021-002` focused Vitest（timeout 240s）

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/usage-query.test.ts"]
```

#### `VAL-WO-03-021-003` ES2024 / NodeNext strict TS（timeout 180s）

```json
["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/usage-query.ts","packages/sdk/src/model/ports/usage-query-projection.ts","packages/sdk/src/model/application/query-usage.ts","packages/sdk/test/item-03/usage-query.test.ts"]
```

#### `VAL-WO-03-021-004` exact static deny（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const ps=['packages/sdk/src/model/domain/usage-query.ts','packages/sdk/src/model/ports/usage-query-projection.ts','packages/sdk/src/model/application/query-usage.ts'];const s=ps.map(p=>fs.readFileSync(p,'utf8')).join('\\n');for(const q of ['AtomicStore','StoredEnvelope','OperationCommand','settleAttempt','UsageReceiptRepository','appendOnce','UsageBudgetApi','CanonicalEventJournal','telemetry','AppData','CredentialHost','ProviderAdapter','ModelApi','pricing','cursorSigner','node:fs','fetch(','process.env','Date.now','Math.random','setTimeout','new Map','new WeakMap','@adeptify/','Nexus','Record<string, unknown>',' as any'])if(s.includes(q))throw new Error(q);"]
```

#### `VAL-WO-03-021-005` exact five-file whitespace（timeout 60s）

```json
["git","diff","--check","--","packages/sdk/src/model/domain/usage-query.ts","packages/sdk/src/model/ports/usage-query-projection.ts","packages/sdk/src/model/application/query-usage.ts","packages/sdk/test/fixtures/item-03/usage-query-v1.json","packages/sdk/test/item-03/usage-query.test.ts"]
```

本WO无Rust production文件，所以没有本地cargo argv。`UsageQueryProjectionPortV1` production source若依赖native snapshot/index，必须由ITEM-02/04真实source WO另给direct cargo test，证明terminal transaction、cursor owner、response loss和restart；Scripted TypeScript gate不能替代。

### 7.4 Definition of Done / handoff

- [ ] `DOD-01` 二十二项blocker全部由唯一owner accepted；source Contract/version/SHA pins无漂移。
- [ ] `DOD-02` ACT-013 immutable `UsageReceiptV1`/exact reader accepted且receipt/time/cost/digest与本页byte-consistent。
- [ ] `DOD-03` ITEM-04 terminal binding有revision/fingerprint/ref+digest并能排除orphan/nonterminal/foreign owner。
- [ ] `DOD-04` production `UsageQueryProjectionPortV1`已accepted，Runtime owner注入且无repository/writer escape。
- [ ] `DOD-05` 五个且仅五个allowlist文件修改；无P0 receipt/budget/Operation/Host/public/package/Rust/artifact/evidence变更。
- [ ] `DOD-06` list/summarize exact closed validation、single source call、deep copy/freeze和stable error precedence通过。
- [ ] `DOD-07` snapshot/cursor/query/source binding、single-use、loss/restart和no-silent-reopen通过真实source gate。
- [ ] `DOD-08` all/model/provider/time list、sparse/empty/final page与fixed sort正确。
- [ ] `DOD-09` summary/trend/bigint/provenance/cost/unknown algebra和digest独立oracle正确。
- [ ] `DOD-10` append/bind/query、same cursor、Runtime restart、projection lag/corrupt race无second owner/no writes。
- [ ] `DOD-11` 84-case fixture、10 literal preimages、16 assertions全部通过，expected不由candidate生成。
- [ ] `DOD-12` 五条direct argv exit0；production source另有必要Host/Rust gates。
- [ ] `DOD-13` ACT-020只re-export accepted public source，P0 baseline不变；ITEM-01 API Report/tarball/clean consumer通过。
- [ ] `DOD-14` handoff只含source pins、五文件diff、84-case/16 assertion coverage、digests、direct results、production projection/ACT020/ITEM01 refs与unresolved=`[]`；不创建证据目录。

任一项失败，execution保持blocked；不能以scripted Port、source TypeScript compile或analytics demo关闭production query任务。

## 8. 失败与恢复

### 8.1 implementation failure

- public/source/receipt/terminal/cursor Contract漂移：停止，产品写入0，返回exact owner+minimal amendment；不写alias、ambient type、shim、local index或cursor wrapper。
- 五文件中任一实现/fixture/test失败：作为单一交付边界回退本任务patch；不修改ACT-013/017、ITEM-04/02、删case、放宽deny或把unknown改0。
- production source缺失或Host/Rust gate失败不修改ACT-021 semantic truth；回到source owner。若reveals terminal/receipt contradiction，进入contract review/reconciliation。
- ACT-020/ITEM-01 activation失败由public/package owner修复；不得deep import或空entrypoint求通过。

### 8.2 runtime invariant

1. ACT-021始终read-only；不存在query rollback、repair、cleanup、append、settle、budget或event动作。
2. source unavailable/corrupt时不从raw receipt Store、event journal、telemetry、current Model/pricing fallback。
3. cursor unknown/consumed/restart invalid时不silent open newwindow；由caller显式决定重新查询并观察新snapshotDigest。
4. partial summary永不返回；cancel/timeout/response loss只产生closed failure或unknown response，不产生side effect。
5. orphan保持不可见；terminal binding contradiction进入reconciliation，不skip、不当0。
6. Runtime restart创建新facade/Port；旧facade/cursor不跨Runtime，durable receipt/terminal truth仍由唯一owner恢复。

### 8.3 consumer handoff

- ACT-020只把accepted `UsageQueryV1/UsageSummaryQueryV1/UsageAggregateV1/UsageTrendBucketV1/UsageQueryPageV1/UsageSummaryV1/UsageQueryErrorCodeV1/UsageQueryApiV1`加入P1 manifest，不导出Port、normalized input、cursor signer、terminal binding或receipt repository。
- ITEM-01把source fragment聚合到official model/testing entrypoint并跑API Report/tarball/clean consumer；不让P1成为P0 activation prerequisite。
- App/ITEM-24只消费immutable page/summary形成chart/telemetry，不持久化为canonical Usage、不反向驱动Budget/Attempt。
- ITEM-30 compat只能在compat package映射Adeptify usage surface；canonical API不导出旧名或旧repository。

## 9. 开工顺序

1. **保持blocked并关闭P0 truth：** accepted ACT-013 receipt/exact read与ITEM-04 terminal binding/reconciliation；产品文件写入0。
2. **冻结projection source：** ITEM-02/04/03接受Runtime-owner terminal-bound `UsageQueryProjectionPortV1` production implementation、snapshot/cursor和真实Host gates。
3. **上收本Item Contract：** 同步CTR-005/012 public schema、trend/bigint/cost/error/preimages、Plan五文件与dependency DAG。
4. **同步P1 consumer：** ACT-020 source manifest只引用ACT-021 accepted declarations；ITEM-01确认package handoff。
5. **复核fixed point：** 二十二项全部关闭后可改`ready / blocked`；真实predecessors accepted后才可`ready / ready`。
6. **Luna Max执行：** 严格顺序`domain schema/digests → read-only Port → Application → fixture → tests`；不得先写projection fake倒推Contract。
7. **direct验收：** 运行`VAL-WO-03-021-001～005`和上游production Host/Rust gates；任一失败不扩大scope。
8. **package后置验收：** ACT-020/ITEM-01 additive export、API Report、tarball、clean consumer通过后回填handoff。
9. **Sol复审：** 核对receipt/terminal/source owner、orphan exclusion、time/sort/bucket/bigint、cursor loss/restart、zero writes、independent oracle与package handoff，再交主Session关闭Action。
