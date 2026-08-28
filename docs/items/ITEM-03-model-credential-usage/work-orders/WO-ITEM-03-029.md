# WO-ITEM-03-029 M2 ModelCall production source

> 本页是 M2 Model 模块唯一实现入口。revision 28消费已accepted `WO-ITEM-05-023` checkpoint `cf1c73f1`，只冻结消除Function↔Model SCC的最小consumer correction；revision 27其余27-file candidate与产品行为保持。首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`；当前诚实状态为`ready/done/accepted`。public/composition仍unavailable，01-026唯一拥有激活。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-029` / `CTR-ITEM-03-092` |
| 设计修订 | `28` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已满足产品前置 | `WO-ITEM-03-028`、`WO-ITEM-04-025`、`WO-ITEM-03-030`、`WO-ITEM-03-031` 与 `WO-ITEM-01-025` R-F Gate 均 `done/accepted`；R-F checkpoint=`c6c677ed` |
| 已关闭产品前置 / 当前设计门 | `WO-ITEM-10-011`、`WO-ITEM-02-015-B`、`WO-ITEM-04-033`与direct predecessor `WO-ITEM-05-023`均`done/accepted`；05-023 checkpoint=`cf1c73f1`。revision 28 correction已`ready/done/accepted`，fresh A级implementation correction review=`ACCEPT 0/0/0` |
| 后继 | `WO-ITEM-05-021`、`WO-ITEM-01-026` |
| 迁移分类 | `借鉴 + 全新组装`；Adeptify 只作行为参考，vendor copy=`0` |
| 风险等级 | `A`：runtime provenance、credential、外部网络、Operation/Attempt、durable Resource/Usage、unknown recovery |
| 完成等级 | `内部完整 / Model source + durable Host dispatch inspection producer`；global trusted construction、Runtime/public/package 激活归 `WO-ITEM-01-026` |

## 1. 功能与目标

把已验收的 Model resolution、Provider、ResultResource、Usage、Operation 与 `ModelNetworkHostPort` 组装为 production ModelCall source。调用方提交 typed Model call input，不提交 `operationRef`、21 键 Host execute payload、secret 或 durable receipt；source 生成并传播 owner-confirmed current refs。成功返回 terminal Operation/Attempt、Usage 与 ResultResource exact refs；结果不确定返回 `reconciliation_required`。

非目标：不修改 package exports、Runtime public facade、global composition、Function/Agent、Provider failover、预算 extension、`PrologueHost` 或 foreign owner 状态机；不以 Memory/TestKit 冒充 production source。`PrologueHost` 继续只承载 Kernel Host 能力，不新增任何 Model feature Port。

## 2. 必要背景与系统边界

既有Model产品前置已关闭：ITEM-04 提供 production ResultResource application，03-030 提供 canonical Provider artifact，03-031 提供 Usage terminal source，R-F 已由 `c6c677ed` accepted；revision 14消费的current Effect lineage foreign seam也已由10-011 implementation accepted关闭。029 自己交付 Model source、七个既有Model-owned Port role、两个只读schema resolution Port、Operation disposition-aware anti-corruption、Model-owned terminal digest，以及 source-internal opaque Runtime binding factory。它只接收由 Model factory 创建且仍 active 的 `M2AcceptedModelRuntimeBindingV1`；binding 同时封装 `RuntimeIdentity`、`VerifiedHostIdentity`、`ModelNetworkHostPort`、exact四方法`M2ModelNetworkAuthorityPreparationPortV1`与10-011 `EffectCurrentLineagePortV1`。WeakSet 只证明该 binding 由 Model factory 创建，不宣称证明结构 identity 与 Port 的 Host provenance。

全局 composition 仍由 01-026 唯一拥有：trusted root封闭创建feature Ports、authority `prepare/inspectBinding/recoverPrepared/complete` producer、effect-receipt citation builder与opaque binding；public caller无Port/identity/binding注入面。authority `inspectBinding`只委托029 Tauri durable authority adapter的同名方法，adapter内部运输existing `model_network_inspect_v1` M2 operation；legacy `ModelNetworkHostPort.inspect(preparationRef)`不得代替。四态事实与Host receipt digest的唯一production owner则归029的现有`model_network_dispatch.rs` SQLite row + `model_network.rs` command branch；01-026只能调用并closed decode该accepted Port，不能注入observation、callback、citation、dispatch ref或consumer verdict。producer只调用accepted PolicyReceipt、Effect prepare/authorize/deny/ask/begin-dispatch/settle/reconcile、HostSandbox、DispatchFence与durable Host inspect owners，不等待M3。029不改`PrologueHost`、Host command registry、Tauri bridge、manifest、ACL或Runtime capability。

唯一写 owner 不变：Session/Operation/Attempt/ResultResource 归 ITEM-04，Usage/Model/Provider/Credential 归 ITEM-03，Contract schema语义/compile归ITEM-05，Tool manifest/schema与frozen-use truth归ITEM-14，secret/network execution归Host。Function 05-023 resolver独占ContractAdmin `get`、direction gate与compiler；Model schema adapter对Contract只调用composition注入的`outputContractSchemas.resolve`并closed decode、投影Provider所需DTO，Model production不得出现任何Function module specifier。Model不读Tool/Contract repository、不解释schema keyword、不凭fingerprint合成schema、不建repository、latest lookup、cache、第二compiler或第二ledger。

### 2.1 revision 19 correction closure

Revision 19完整保留revision 18对revision 15 implementation review与revision 16/17 Contract review全部P1的冻结，并只关闭实现预验收暴露的module-core topology冲突；执行者不得用局部测试替代这些Contract：

1. `start`必须在**第一次 dependency call之前**完成整个caller graph的closed projection与fresh frozen copy；不是只检查top-level shape。`selection/requiredCapabilities/messages/options/structuredMode/timeouts/frozenTools`及全部nested arrays/objects、optional presence、dense index、accessor/Proxy/symbol/inherited/cycle均在`operations.prepare`前决定。accepted `projectFrozenModelToolsForCallV1`只证明metadata bundle relation，不能产生`CompiledJsonSchemaV1`；合法`frozenTools`随后必须经factory捕获的`toolSchemas.resolve`读取同一accepted ITEM-14 frozen-use snapshot并形成真实tool definitions。非`none` `structuredMode`必须由Model经`contractSchemas.resolve`把exact `{schemaVersion:1,outputContract}`交给composition注入的`outputContractSchemas.resolve`恰一次，并只从其closed五键结果形成真实Provider structured-output request；ContractAdmin `get`、direction gate与compiler只在Function 05-023 resolver内部发生。禁止硬编码`toolDefinitions=[]`、`structuredOutput={kind:"none"}`，也禁止凭fingerprint/fixture造schema。
2. dispatched终态顺序唯一为`Provider consume/finalize → authority complete → ResultResource create → structuredOutput finalize → Usage commit → Operation settle`。Provider failed/cancelled/stream-loss也必须先`Provider finalize`取得canonical terminal artifact，再完成authority；authority未settled或reconciliation-required时后三个durable owner与Operation均call=`0`。
3. Host authority、ResultResource、Usage与Operation四个durable owner的response-loss都只可用各owner的same-key replay/inspection证明commit；source保留已经closed确认的refs/digests/evidence，不能把timeout/throw当未提交、不能重发network/Provider、不能越过未知前驱调用后继。Structured Output只在Resource ref已证明后运行；其不确定结果进入`structured_output` reconciliation并保留Resource evidence。Operation settle永远最后，settle不确定只进入`operation_settle` reconciliation。
4. adapter必须直接复用`model/core/application/call-model.ts`唯一`projectM2OperationMutationFactV1`、`computeM2ModelCallSettlementIntentFingerprintV1`与`computeM2ModelCallTerminalDigestV1`；`m2-model-call-source.ts`不得复制Operation receipt keys/presence/三态算法、两种digest的tag/FRAME/limits/preimage helper。settlement-intent helper只进入pre-settle command，public terminal helper只在owner返回final pair后进入最终结果。
5. Effect current-lineage只消费accepted ITEM-10 `EffectCurrentLineageInspectionResultV1`及其owner-decoded state-specific optional presence；Model只核对stored original/current id、Session/Operation与authority cross-owner relation，不在adapter声明第二套Effect state→Policy/Fence/terminal presence表，不读Effect row/codec，也不以shape-valid optional refs补缺。
6. SQLite schema必须分别覆盖fresh create、legacy-six-column open migration与current-twenty-four-column open三条真实路径；每条在一个`BEGIN IMMEDIATE` transaction内完成exact table/PK/24-column/one-partial-index核对与必要DDL，任何unknown column/PK/index/half-upgrade/DDL failure整事务rollback，禁止fresh先commit legacy六列再二次升级或command-time机会式迁移。
7. durable owner每次bind replay、binding inspect、prepare assertion、dispatch inspect与mutation前，都从stored immutable columns按本页公式重算`authorityBindingDigest`并与stored digest逐字一致；不得只信digest column。七phase exact不变量固定为`bound@1 / claimed@2 / dispatching_ambiguous@3 / known_not_dispatched@4 / active@4 / terminal@5 / unknown@5`，并逐phase核对terminal/reason/receipt/Host epoch presence；任何revision、presence、digest或immutable relation漂移=`STORAGE_CORRUPT|MODEL_NETWORK_MISMATCH`且无外网写。
8. `model-network-dispatch-inspection.v1.json`只给Rust真实Host/storage lane提供closed schedule/input/expected facts；`crates/prologue-storage/tests/model_network_dispatch_promote.rs`与`crates/prologue-host-tauri/tests/item_03_model_network.rs`必须真实file-backed SQLite commit、drop旧Store/Host、reopen数据库、创建new Host epoch并证明durable row/epoch/phase。`model-call-prepared-authority-recovery.v1.json`只给TypeScript source lane提供录制的Host-owner `inspectBinding/inspect` snapshots与Effect owner snapshots；runner必须销毁旧source/binding、创建new Runtime identity/new opaque binding，再由closed adapter parity驱动recover/complete。TS lane不得宣称SQLite/Host durability，Rust lane不得宣称Model source恢复控制流；两条证据合起来也不标成单一cross-language end-to-end。两边都禁止按`caseId`或字符串名单直接选择expected。
9. schema resolution factory与DTO逐字归§6.1：Tool resolver只能以accepted `AdminFreezeService.resolveForUse`取得`CanonicalToolManifestV1.inputSchema`，并逐项绑定bundle/session/ref/name/description/input+output fingerprint/snapshot/use digest；Contract consumer只能把exact `{schemaVersion:1,outputContract}`交给composition注入的`outputContractSchemas.resolve`恰一次，并closed decode其exact五键结果。Function 05-023 resolver独占`ContractAdminServiceV1.get`、`definition.direction === "output"` gate、`compileContractDefinitionV1`与ref/schema/definition fingerprint关系核对；Model不得import Function type/value或产生任何Function module specifier。合法active但`direction:"input"`由foreign resolver返回owner relation mismatch，不是可降级schema：owner-confirmed pair后稳定进入`reconciliation_required/input`，Provider prepare/credential/authority/network均为0。任何missing/stale/mismatch/malformed/extra/symbol/accessor/Proxy或owner throw均在Provider prepare前fail closed；Model不得读取foreign repository、复写compiler或接受caller-supplied compiled schema。
10. 本修订不新增跨层runner或状态系统。schema owner parity使用新增`model-call-schema-resolution.test.ts`，TS source recovery继续使用existing Vitest runner，Rust durability继续使用existing Cargo integration test targets；每条命令的证明范围以§7.2为准。
11. `model/adapters/m2-model-call-source.ts`与`m2-model-call-schema-resolution.ts`不得deep import `model/core/application|ports|domain`。`model/core/index.ts`必须对`call-model.ts`新增的两个runtime owner helper，以及`model-call.ts`新增/既有但未投影的全部declaration做exact named export；两个adapter只能从`../core/index.js`消费这些Model-owned declarations。`model-core-boundary.test.ts`同步既有028 exact export集合、证明两个M2 adapter的Model core edge只落到index，并保留任意non-core direct import mutant必杀。该internal projection不进入package/public export或API Report，不新增wrapper、barrel或第二owner。

### 2.2 revision 20 implementation-review correction

Revision 20完整保留revision 19的index-only topology与revision 18其余产品行为，只冻结以下七项；除第2项为Contract循环纠偏外，其余均是把现有实现拉回既有Contract：

1. **Operation current pair。** `prepare/prepareAttempt/markDispatched/settleAttempt/markAttemptUnknown/cancel`每次只消费上一owner receipt经唯一projector得到的`currentOperationRef + currentAttemptRef|verifiedAttemptRef`，并立即用新pair替换Session mutation context；receipt union里的`historicalOperationRef/historicalAttemptRef`永不进入下一命令。唯一稳定例外是mark前显式冻结的`originalPreparedAttemptRef`，它只服务network authority lineage，角色逐字由revision 21 §2.3定义。focused test必须以真实owner projection推进至少`Operation revision 1→2→3`，覆盖`applied/replayed/no_change`，证明mark、Host live execute、authority completion、settle与terminal返回都使用当时current pair，而fingerprint/binding/network preparation仍使用original prepared ref。
2. **解除dispatch fingerprint循环。** authority prepare input的`dispatch`从两键改为exact一键`{idempotencyKey}`，不再接收caller/source计算的fingerprint。authority producer在同一受信构造边界取得Sandbox、Policy、original prepared Effect、planned Fence与target后，以`originalPreparedEffectRef`作为stable lineage root调用accepted `computeModelNetworkGuardDigestV1`，再用该guard、Attempt、Fence与network request digest调用唯一`computeModelNetworkDispatchFingerprintV1`；只有这个值可进入durable bind。authorized result新增exact `dispatchFingerprint`并随stored binding返回。Model source用相同owner函数、returned Fence与**original** prepared Effect重算guard/fingerprint并逐字核对，之后同一fingerprint才进入M2 network prepare、Operation mark、Host execute与authority complete；current dispatching Effect ref仍单独进入Host live-check。禁止preliminary digest、第二tag/preimage/helper或把current mutable Effect revision编码进stable guard。
3. **whole-input first-call preflight。** `start`在Operation/Resolution/Input/Tool/Contract等任一dependency前，必须复用accepted Model core closed projector/validator完成整个caller graph copy；`seed=-0`、Operation/Attempt id含`/`、0或1025 messages、stop单项UTF-8超过1024 bytes/总计超过16384 bytes、正文/数组上限、nested accessor/symbol/Proxy/cycle均call=`0`并稳定`MODEL_INPUT_INVALID`。adapter不得维护弱化的第二套id/options/message decoder。
4. **不确定结果不自动重放。** Structured Output finalize恰调用一次；throw/reject直接返回`reconciliation_required/structured_output`并保留owner-confirmed ResultResource refs，Usage/Operation=`0`。Provider finalize仍须取得canonical artifact；不存在owner inspection Contract的foreign finalize不得用catch后二次调用猜commit。authority、Resource、Usage与Operation只按§6.2已冻结的same-key owner语义恢复。
5. **owner result exact binding。** `inspectBinding/recoverPrepared/complete`结果逐字段绑定expected stable binding、stored digest、Attempt、Sandbox、Policy、original/current Effect、Fence、dispatch fingerprint、phase/revision；completion还要求returned current Effect与requested/lineage current ref相同。ResultResource与Usage success必须用exact closed decoder取得ref/digest，禁止raw property access、`any`、optional probing或shape-only success。每项ref/digest/revision drift都有negative test且后继call=`0`。
6. **真实双lane恢复证据。** TS fixture必须携带可执行closed binding/dispatch/Effect snapshots与schedule，table-drive bind response-loss、mark response-loss前后、prepared bound cancel、active/unknown completion等窗口；每案销毁old source/binding，创建new Runtime identity/new opaque binding，禁止按caseId/字符串名单分派。Rust runner必须实际读取`model-network-dispatch-inspection.v1.json`，file-backed close/reopen覆盖fresh/legacy/current/unknown/half-schema/rollback，不能用字符串存在性或同process harness冒充。
7. **exact internal type。** `M2ModelCallFactoryDependenciesV1.runtimeBinding`必须是`M2AcceptedModelRuntimeBindingV1`，不是`object`；WeakSet runtime brand不因此放宽，compile assertion同时拒绝plain object。

### 2.3 revision 21 Contract-review correction

Revision 21完整保留revision 20的七项纠偏，只关闭fresh Contract review `REJECT 0/2/0`：

1. **mutable Effect不进入stable摘要。** authorized `authorityDigest` preimage删除`currentEffectRef`，只保留revision-1 `originalPreparedEffectRef`。returned `currentEffectRef`仍是exact owner result，必须由accepted Effect lineage/current-state关系与Host live-check逐字验证，但它不进入guard、network preparation receipt、dispatch fingerprint、authorityDigest、authority binding digest或stable key。测试必须证明current Effect revision推进时这五个stable digest逐字不变，foreign id/state/Fence relation仍fail closed。
2. **Attempt双角色。** `originalPreparedAttemptRef`是`prepareAttempt` owner receipt确认的prepared ref，唯一进入network request digest、dispatch fingerprint、authority durable row与M2 network preparation；它在整个dispatch authority lineage中immutable。`markDispatched(applied)`返回的`currentAttemptRef`是live dispatched direct successor，进入Host execute二十一键、后续authority completion、ResultResource/Usage/Operation terminal与最终terminal。Host row验证execute Attempt必须与stored original `kind+id`相同且`currentAttemptRef.revision === originalPreparedAttemptRef.revision + 1`；它不把live ref写回stable row或重算fingerprint/binding digest。Host返回的`dispatchReceiptRef`使用live current revision，durable row receipt digest继续绑定original prepared ref。`replayed/no_change`仍execute=0；recovery的dispatched/unknown/cancelled current refs只与stored original比较kind+id并由Session owner state证明，不用latest或由Model猜revision。

### 2.4 revision 22 Contract-review correction

Revision 22完整保留revision 21的两项纠偏，只关闭fresh Contract review `REJECT 0/1/1`：

1. **durable dispatch receipt事实源。** 24列row继续只保存`originalPreparedAttemptRef`，不增加live Attempt列、不回写stable row。bind/prepare只接受original revision `1..2_147_483_646`；execute仍必须消费mark owner returned same-id direct successor。Host在同一execute command验证该关系后，live返回直接投影`dispatchReceiptRef={kind:"model-network-dispatch",id:"mndisp:"+currentAttempt.id,revision:currentAttempt.revision}`。durable row只有进入`active@4|terminal@5`才证明该Host command已经通过direct-successor门；对应inspection以checked addition从stored original投影相同receipt：id=`"mndisp:"+stored attempt_id`、revision=`stored attempt_revision+1`。这只是Host-owned receipt投影，不恢复或声称current Attempt；Model仍只从Session owner取得current ref，并把inspection receipt与该owner ref逐字段exact核对。stored original revision不在可加一范围、active/terminal phase不能安全投影、或receipt与Session current ref漂移一律closed为corrupt/mismatch并进入reconciliation，禁止wrap、latest、Model arithmetic或row rewrite。
2. **恢复证据。** Rust file-backed lane必须close/reopen后分别证明active与terminal inspection byte-exact返回上述receipt，并覆盖original revision=`2_147_483_646`成功投影max revision、revision=`2_147_483_647`在bind前拒绝及corrupt retained row fail closed；TypeScript lane必须在execute response-loss/restart场景从Session owner取得current Attempt，再核对Host receipt exact等于该ref，绝不从stored original自行加一。当时页尾、Item、GOAL与roadmap同步为revision 22，状态仍为`incomplete/blocked`。

### 2.5 revision 23 Contract-review correction

Revision 23完整保留revision 22的receipt-only投影、checked revision与恢复边界，只关闭fresh Contract review `REJECT 0/1/0`：

1. **receipt-safe Attempt ID。** accepted Session/Kernel的Attempt ID通用域仍是UTF-8 `1..256` bytes，但本Model source固定生成`dispatchReceiptRef.id="mndisp:"+attemptId`，7-byte前缀使本纵切必须在首个dependency call前收窄caller `attemptId`为UTF-8 `1..249` bytes。250～256-byte输入稳定`MODEL_INPUT_INVALID`，`operations.prepare`及全部后继call=`0`；不得按JavaScript UTF-16 code unit计数、截断、hash替换或到Host receipt decode时才拒绝。249-byte合法输入继续走accepted Operation owner并产生exact 256-byte receipt ID。
2. **Host defense-in-depth与证据。** `bindPrepared`在任何row mutation前独立要求stored original Attempt ID UTF-8 `1..249` bytes，同时保留revision `1..2_147_483_646`；foreign caller不能绕过source把250-byte Attempt写入24列row。TS literal必须证明249-byte caller成功进入owner链并使live/active/terminal receipt通过Kernel ExactRef decoder，250-byte caller在whole-input preflight零调用拒绝；Rust file-backed literal必须证明249-byte bind/execute/active/terminal成功，250-byte bind在row不存在且token/DNS/socket/write=`0`前拒绝。corrupt retained 250-byte active/terminal rowinspection fail closed，不截断、不回写。当时页尾、Item、GOAL与roadmap同步为revision 23，状态仍为`incomplete/blocked`。

### 2.6 revision 24 implementation-review correction

Revision 24完整保留revision 19～23的产品、安全、Port、Host row与249-byte边界，只关闭revision 23 fresh implementation review `REJECT 0/2/0`，并新增一个不可绕过的foreign predecessor：

1. **两种digest分域。** ITEM-04 `settleAttempt/cancel` command字段名`terminalFingerprint`、Port shape、持久化和幂等行为不变；029对该opaque字段的唯一语义改为pre-settle `settlementIntentFingerprint`。Model core新增唯一helper `computeM2ModelCallSettlementIntentFingerprintV1`，domain tag=`prologue-m2-model-call-settlement-intent-v1\0`，继续使用与public terminal helper相同的canonical FRAME/limits数值但独立常量与tag。`computeM2ModelCallTerminalDigestV1`只生成M2 public terminal `receiptDigest`，不得出现在settle/cancel command构造路径，也不得要求与stored fingerprint相等。
2. **exact settlement-intent preimage。** completed=`[1,"settle-attempt","completed",preOperationRef,preAttemptRef,terminalResultRef,resultResourceRefs,usageReceiptRefs,usageReceiptDigests]`；failed=`[1,"settle-attempt","failed",preOperationRef,preAttemptRef,errorCode,false,true,resultResourceRefs,usageReceiptRefs,usageReceiptDigests]`；cancelled=`[1,"settle-attempt","cancelled",preOperationRef,preAttemptRef,reasonCode,resultResourceRefs,usageReceiptRefs,usageReceiptDigests]`；authority-bound cancel=`[1,"cancel-operation","authority-bound-not-dispatched",preOperationRef,preAttemptRef,"MODEL_CANCELLED","model-authority-bound-not-dispatched",authorityBindingRef,authorityBindingDigest,[],[],[]]`。exact-ref arrays必须fresh frozen、dense、unique并保持owner-confirmed顺序；Usage digest array只要求fresh frozen、dense/bounded、canonical sha256 grammar并与Usage refs等长，允许不同Usage refs按位置携带相同digest。Provider failed/cancelled已有nonempty Usage ref时必须传入同一owner-confirmed digest。
3. **settle顺序。** freeze pre-settle pair与完整evidence→新helper计算intent→freeze一次完整command→owner mutation→唯一projector接受`applied|replayed|no_change`并更新final pair→必要authority complete→只在final pair与全部后置owner闭合后调用public terminal helper一次→return。禁止从pre-settle ref推算successor、使用historical refs、caller提供fingerprint、把intent复制进public terminal或在settle前计算completed/failed/cancelled public digest。
4. **response-loss。** 第一次调用前冻结的command在一次retry中byte-equivalent复用；loss-before-commit最终`applied`，commit-before-loss最终`replayed|no_change`。第二次仍throw/malformed/relation drift时只返回`reconciliation_required/operation_settle`，不第三次mutation、不伪造终态。Host execute、Provider finalize、ResultResource、Structured Output、Usage都不重复。
5. **跨进程terminal重建。** `M2OperationSourceV1` additive增加只读`replayTerminal(input:unknown):Promise<unknown>`。每次`prepare + prepareAttempt`取得owner-confirmed current pair后、任何Resolution/Schema/Credential/authority/network前，source调用它一次：仅该exact调用返回accepted `INVALID_TRANSITION`时表示Operation尚未terminal并继续正常链；成功则closed decode已accepted `CTR-ITEM-04-128`，要求projection Operation/Attempt exact等于current pair且Model terminal必须有Attempt。completed exact要求`terminalResultRef` present、`resultResourceRefs`恰为包含同一ref的singleton、Usage ref/digest恰一对；failed/cancelled接受owner-confirmed有界arrays。cancel reason exact映射为`MODEL_TIMEOUT→MODEL_TIMEOUT`、`MODEL_CANCELLED|model-authority-bound-not-dispatched→MODEL_CANCELLED`，其他code/reason、zero-attempt、malformed或relation drift只返回reconciliation。Model信任ITEM-04已验证的stored opaque fingerprint，不从final refs反推pre-settle intent；public digest仍只按现有terminal preimage与final pair计算一次。`WO-ITEM-04-033`已在checkpoint `753d9004` accepted，029仍不得自行查询Operation Store或扩写foreign DTO。
6. **真实双lane fixture。** TypeScript recovery fixture新增实际执行的authority bind loss-before/commit-before-loss与mark loss-before/commit-before-loss四rows，每row销毁旧source/binding，创建new Runtime identity/new opaque binding，并由schedule决定真实owner mutation/故障时点；另以actual ITEM-04 service/fault wrapper覆盖三terminal的settle loss-before/commit-before与fresh-service terminal replay。Rust dispatch fixture改成declarative `cases[]`，runner只按`action.kind`执行真实file-backed Store/Host API，不按case name分派；必须覆盖fresh/legacy/current、unknown/half rollback、七phase、same/new epoch close-reopen、terminal、249/250、max-safe/max-reject与corrupt retained rows。

### 2.7 revision 25 Contract-review correction

Revision 25完整保留revision 24已经冻结的实现范围，只关闭fresh Contract review `REJECT 0/3/1`暴露的Contract内在矛盾：

1. prepared-bound authority cancel的`terminalFingerprint`只用`computeM2ModelCallSettlementIntentFingerprintV1`及§2.6冻结的authority-bound cancel preimage计算；public terminal digest只在Session owner返回final cancelled pair且authority cleanup闭合后计算。
2. `M2OperationSourceV1` exact method set固定为七个方法，并包含只读`replayTerminal`。每次owner-confirmed `prepare + prepareAttempt` pair之后都先且只调用一次该read；成功terminal立即重建返回，只有该exact read返回accepted `INVALID_TRANSITION`才表示nonterminal并继续。Resolution、Schema、Credential、authority bootstrap/prepare与network均在它之后；其他Operation mutation/read上的`INVALID_TRANSITION`继续进入reconciliation。
3. completed replay只接受一个结果与一个Usage pair：`terminalResultRef`必须存在，`resultResourceRefs`必须恰为长度1且唯一元素逐字段等于它，`usageReceiptRefs`与`usageReceiptDigests`都必须恰为长度1并按位置绑定。failed/cancelled继续接受owner-confirmed有界arrays。
4. revision 23相关同步文字只描述当时状态；当时current metadata、Contract、Behavior、Item与GOAL/roadmap统一为revision 25，状态仍为`incomplete/blocked`并等待fresh scoped A级Contract review。

### 2.8 revision 26 Contract-review correction

Revision 26完整保留revision 25的Contract答案，只关闭fresh Contract review `REJECT 0/1/1`：

1. literal oracle必须同时覆盖：两个不同的`usageReceiptRefs`配同一个canonical Usage digest时，failed/cancelled settlement-intent与terminal replay均必须接受且保持位置绑定；重复exact Usage ref、重复ResultResource ref或ref/digest长度不等必须拒绝。任何实现若对Usage digest array施加uniqueness，或未对exact-ref arrays施加uniqueness，测试必须失败。
2. revision 23/24/25段落只以过去时记录当时授权与状态；current metadata、Contract、Behavior、Item、GOAL与roadmap统一为revision 26，状态仍为`incomplete/blocked`并等待fresh scoped A级Contract review。

### 2.9 revision 27 Contract-review correction

Revision 27完整保留revision 26的Contract答案，只关闭fresh Contract review `REJECT 0/1/1`：

1. 两个不同Usage refs共享同一canonical digest的正例只属于failed/cancelled settlement-intent与terminal replay；completed仍恰为single Usage pair，不能承载该双ref正例。重复exact Usage ref、重复ResultResource ref或ref/digest长度不等的负例继续覆盖failed/cancelled。
2. Plan与全部current metadata统一为revision 27；revision 25/26 review结果只用过去时记录，不再冒充current gate。fresh scoped A级Contract review已`ACCEPT 0/0/0`。

revision 27沿用revision 24/25/26的correction-only实现allowlist：

```text
packages/sdk/src/model/core/application/call-model.ts
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/core/ports/model-call.ts
packages/sdk/src/model/adapters/m2-model-call-source.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
packages/sdk/test/item-03/model-call-operation-ref.test.ts
packages/sdk/test/item-03/model-call-production.test.ts
packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts
packages/sdk/test/fixtures/item-03/model-call-prepared-authority-recovery.v1.json
packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts
packages/sdk/test/fixtures/item-03/model-network-dispatch-inspection.v1.json
crates/prologue-storage/tests/model_network_dispatch_promote.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
```

其中revision 24当时只允许`model-call.ts`给`M2OperationSourceV1`增加`replayTerminal`，不扩其他Port；revision 23 accumulated candidate仍按§6.4全量allowlist验收。revision 26继续禁止修改ITEM-04、Rust production、Host command/ACL/bridge、24列schema、public/API或01-026 composition。

### 2.10 revision 28 topology correction

Revision 28完整保留revision 27其余27-file candidate、产品行为、public/API、Port DTO、状态机、Host command/schema与validation baseline，只关闭`rf-gate-topology`报告的Function↔Model production SCC。direct predecessor `WO-ITEM-05-023`已`done/accepted`并形成checkpoint `cf1c73f1`；本修订不再修改Function owner或composition。

1. revision 28实现diff只允许修改`packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts`，以及为证明本纠偏确有必要的`packages/sdk/test/item-03/model-call-schema-resolution.test.ts`、`packages/sdk/test/item-03/model-core-boundary.test.ts`、`packages/sdk/test/fixtures/item-03/model-call-schema-resolution.v1.json`。fixture若现有owner mutations已足够则保持不变。revision 27其余candidate文件diff必须与本修订前一致，不得顺带修复或重写。
2. `m2-model-call-schema-resolution.ts`及全部Model production source对Function module的static value import、static type import、export-from、TypeScript `importType`、dynamic import、`require`所有specifier exact为0；不得以`import type`、alias、barrel、shim、reflection或scanner exemption规避。
3. `createM2StructuredOutputContractResolverV1` factory root exact keys冻结为`schemaVersion,outputContractSchemas`。Model本地只把`outputContractSchemas`当unknown一方法object：closed要求plain own enumerable data key恰为`resolve`且为function，factory阶段捕获该method与original receiver，运行期不`bind`、不重读object/method。后继`WO-ITEM-01-026` trusted composition负责用actual `ContractAdminServiceV1`构造accepted 05-023 resolver并object injection；029不修改`src/composition/**`，也不导入Function type来证明provenance。
4. Structured Output输入继续exact `{schemaVersion:1,outputContract}`；Model对captured foreign owner `resolve`恰调用一次。success只closed decode exact五键`schemaVersion,outputContract,compiledSchema,schemaFingerprint,definitionFingerprint`：schemaVersion=1、outputContract与input same exact ref、Kernel compiled-schema validator通过、compiled schema fingerprint与外层schema fingerprint逐字一致、definition fingerprint为canonical sha256。之后fresh-copy/freeze为既有M2 result。Model不得读取definition/limits，不得调用或捕获Contract get/compiler，不得维护第二schema reader/canonicalizer或fingerprint→schema table。
5. foreign failure只closed读取own enumerable safe三元组`code,retry,recovery`，不读取message/stack/cause/raw body。accepted stale exact三元组`OUTPUT_CONTRACT_STALE/never/refresh_ref`唯一映射existing `MODEL_INPUT_RESOURCE_STALE`；`OUTPUT_CONTRACT_RESOLVER_INVALID/never/recompose_runtime`、`OUTPUT_CONTRACT_INPUT_INVALID/never/fix_input`、`OUTPUT_CONTRACT_RELATION_MISMATCH/never/reconcile`以及unknown/malformed/hostile throw统一映射existing `M2_SCHEMA_OWNER_RELATION_MISMATCH`，由owner-confirmed pair进入`reconciliation_required/input`。任何failure无raw body泄漏，Provider prepare/credential/authority/network=0。
6. focused integration必须actual构造05-023 `createOutputContractSchemaResolverV1`与actual `createContractAdminServiceV1`：active output成功，active input direction经foreign resolve恰一次后relation mismatch且Provider链0；structured `none`时foreign resolve=0。AST/graph test必须证明Model Function specifier=0、Model Contract get/compiler/schema reader=0、full production multi-node SCC=0且architecture scanner无exemption；Function accepted resolver/compiler行为只由05-023测试拥有，029不复制其第二套owner测试。
7. 本修订风险仍为A，但不改变public/Port/API/state machine。fresh scoped A级Contract re-review Blocker/P1/P2=`0/0/0`；首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`。§7全量门已通过，页首已同步为`ready/done/accepted`。

## 3. 架构位置与调用链

```text
M2 Model source.start(schema-1 caller input；无 operationRef)
→ Operation.prepare / prepareAttempt（取得 owner-confirmed current refs）
→ Operation.replayTerminal exact read（terminal则用CTR-128重建并返回；nonterminal继续，零外部owner）
→ recovery gate：只重建stable authorityBindingRef → captured authority.inspectBinding → 10-011 inspectCurrent → authority.recoverPrepared|complete
→ Resolution + resolved input
→ frozen metadata projector → ITEM-14-backed toolSchemas.resolve → full tool definitions
→ non-none structured mode → ITEM-05-backed contractSchemas.resolve → compiled output schema
→ Provider request/options prepare
→ Credential authorize
→ opaque binding.authority.prepare(current Attempt + canonical target/request + idempotency key；不提交fingerprint)
→ authority producer: Sandbox/Fence prerequisites → 以original prepared Effect重算guard及唯一dispatch fingerprint → durable stable authority bind → Effect authorize → begin-dispatch/inspect
→ Model以returned Fence/original Effect重算并核对同一fingerprint → dispatching Effect + authorized refs → network preparation
→ Operation.markDispatched(applied)
→ captured ModelNetworkHostPort.execute（Host-side live authority touch）
→ Provider consume/finalize → canonical finished artifact
→ captured authority.inspectBinding → 10-011 inspectCurrent → opaque binding.authority.complete（按stable authority binding执行Host exact inspect；另用Effect owner-confirmed current exact ref settle或reconciliation-required）
→ ResultResource writer → Structured Output finalize → Usage terminal source
→ Operation settle completed|failed|cancelled
→ schema-1 terminal union；不确定则 reconciliation_required
```

`model/core` 只依赖七个既有Model-owned runtime roles与两个只读schema resolution roles；新增 authority Port 只消费 Model 已验证的当次事实并返回 owner refs，不 mint authority。`model/core/index.ts`是这些core declaration对adapter的唯一internal投影；两个M2 adapter不得deep importcore子层。`model/adapters/m2-model-call-schema-resolution.ts`的Tool path映射accepted ITEM-14 frozen-use；Contract path只调用composition注入的`outputContractSchemas.resolve`并把closed五键结果映射成schema-bearing Model DTO，Function 05-023 resolver独占ContractAdmin `get`、direction gate与compiler，Model production对Function所有specifier为0。`m2-model-call-source.ts`再组装Provider request；同Item的Tauri adapter只把existing inspect command closed映射成durable dispatch inspection Port。authority/lifecycle orchestration producer归01-026，durable four-state producer归本WO，Tool/Contract schema事实仍归14/05，四者不能互相冒充。

## 4. 技术逻辑

### 4.1 exact schema-1 caller input

`M2ModelCallStartInputV1` 是 exact plain-data object。required keys 恰为：

```ts
type M2FrozenModelToolBundleInputV1 = Readonly<{
  schemaVersion: 1;
  bundleRef: ExactRef<"frozen-resource-bundle">;
  receiptDigest: `sha256:${string}`;
  capabilityContextDigest: `sha256:${string}`;
  entries: readonly Readonly<{
    ref: ExactRef<"tool">;
    revision: number;
    name: string;
    description: string;
    inputSchemaFingerprint: `sha256:${string}`;
    outputSchemaFingerprint: `sha256:${string}`;
    snapshotDigest: `sha256:${string}`;
    useDigest: `sha256:${string}`;
  }>[];
}>;

type M2ModelCallStartInputV1 = Readonly<{
  schemaVersion: 1;
  sessionRef: ExactRef<"session">;
  operationId: string;
  attemptId: string;
  selection: ResolveModelSelectionV1;
  requiredCapabilities: ModelCapabilityRequirementV1;
  messages: readonly ModelMessageInputV1[];
  options: ModelCallOptionsV1;
  structuredMode: StructuredMode;
  timeouts: ModelCallTimeoutsValueV1;
  idempotencyKey: string;
  frozenTools?: Readonly<{
    bundle: M2FrozenModelToolBundleInputV1;
    tools: readonly Readonly<{
      ref: ExactRef<"tool">;
      name: string;
      description: string;
      inputSchemaFingerprint: `sha256:${string}`;
      outputSchemaFingerprint: `sha256:${string}`;
    }>[];
  }>;
  signal?: AbortSignal;
}>;
```

只有 `frozenTools`、`signal` 可 absent；`frozenTools` present 时其 root keys 恰为 `bundle,tools`，并由 accepted `projectFrozenModelToolsForCallV1` 消费，`options.toolChoice` 是唯一 tool choice。caller input **没有** `operationRef`、`attemptRef`、model/provider resolved identity、fingerprint、credential/use token、policy/sandbox/effect/network receipt、`execute`、adapter state、terminal fingerprint、Host/bridge/fetch/callback 或 raw secret；上述值全部由 source 从 accepted owner 输出生成。source在第一次dependency call（包括`operations.prepare`）前一次性closed project整个graph并fresh-copy/freeze；top-level与所有nested objects/arrays都拒绝extra/symbol/accessor/inherited/Proxy/cycle/sparse index、错误schema/ref/digest/id/key和非法optional presence。`signal`只允许真实`AbortSignal`且不被canonical遍历。任一失败投影`MODEL_INPUT_INVALID`且所有dependency call=`0`。

合法`frozenTools`不能只通过shape检查后丢弃：其bundle先进入accepted metadata projector，再把fresh copied frozen bundle与caller tool rows交`toolSchemas.resolve`；owner-backed result逐项带完整`CompiledJsonSchemaV1 inputSchema`，按原frozen order形成Provider `toolDefinitions`，`options.toolChoice`与同一bundle核对。合法非`none` `structuredMode`必须把exact `outputContract`交`contractSchemas.resolve`，以owner-backed compiled schema形成Provider `structuredOutput`；source保留这组validated mode/Contract relation，Resource发布后仍只按accepted `structuredOutput.finalize({schemaVersion,resultRef})`签名调用既有Contract-bound service，不向foreign finalize新增schema参数。`none`只由caller真实选择得到且`contractSchemas` call=0；frozenTools absent时`toolSchemas` call=0。禁止adapter用空tools/none structured占位覆盖present输入，禁止caller/factory fixture直接提交compiled schema。

## 5. Contract

公共行为由 `BEH-ITEM-03-056` 冻结；本切片消费 `CTR-ITEM-04-121` 与 `CTR-ITEM-03-086/087`，不得重定义 foreign owner。

### CTR-ITEM-03-092

**Surface：** source-internal `packages/sdk/src/model/adapters/m2-model-call-source.ts#createM2ModelCallSourceV1`、`createM2AcceptedModelRuntimeBindingV1`、`invalidateM2AcceptedModelRuntimeBindingV1`、opaque `M2AcceptedModelRuntimeBindingV1`、`M2ModelCallSourceV1`、`M2ModelCallStartInputV1` 与 `M2ModelCallTerminalV1`；`packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts`只导出source-internal `createM2FrozenToolSchemaResolverV1/createM2StructuredOutputContractResolverV1`；Model-owned `M2FrozenToolSchemaResolverPortV1`、`M2StructuredOutputContractResolverPortV1`、schema-bearing DTO、`M2ModelNetworkAuthorityPreparationPortV1`、Operation anti-corruption union与receipt/input纠偏只落在 `model/core/ports/model-call.ts` 与 `model/core/application/call-model.ts`。不增加 package export、global composition、`PrologueHost` feature Port 或 Runtime capability。

**输入 / 输出：** factory 只接 §6 closed dependencies；`start(M2ModelCallStartInputV1) → Promise<M2ModelCallTerminalV1>` 只接 §4 exact input，caller 不提交 `operationRef`。terminal 是以下 exact schema-1 union，四个 variant 不得增删/改名字段：

```ts
type M2ModelCallTerminalV1 =
  | Readonly<{
      schemaVersion: 1;
      kind: "completed";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      resultResourceRef: ExactRef<"result-resource">;
      usageReceiptRef: ExactRef<"usage-receipt">;
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "failed";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      code: M2ModelCallFailureCodeV1;
      resultResourceRefs: readonly ExactRef<"result-resource">[];
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "cancelled";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      code: "MODEL_CANCELLED" | "MODEL_TIMEOUT";
      resultResourceRefs: readonly ExactRef<"result-resource">[];
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "reconciliation_required";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      stage: M2ModelCallReconciliationStageV1;
      inspectRefs: Readonly<{
        networkPreparationRef?: ExactRef<"model-network-preparation">;
        dispatchReceiptRef?: ExactRef<"model-network-dispatch">;
        resultResourceRefs: readonly ExactRef<"result-resource">[];
        usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      }>;
      receiptDigest: `sha256:${string}`;
    }>;
```

`M2ModelCallFailureCodeV1` 恰为 `MODEL_INPUT_INVALID | MODEL_INPUT_RESOURCE_STALE | MODEL_INPUT_RESOURCE_UNSUPPORTED | MODEL_INPUT_RESOURCE_UNAVAILABLE | MODEL_RESOLUTION_DENIED | MODEL_RESOLUTION_AMBIGUOUS | MODEL_REF_STALE | MODEL_CAPABILITY_MISMATCH | MODEL_OPTION_UNSUPPORTED | MODEL_TOOL_DEFINITION_STALE | MODEL_TOOL_CHOICE_UNAVAILABLE | IDEMPOTENCY_CONFLICT | CREDENTIAL_NOT_FOUND | REAUTH_REQUIRED | CREDENTIAL_UNAVAILABLE | ATTACHMENT_MISSING | ATTACHMENT_MISMATCH | NETWORK_DENIED | NETWORK_ENFORCEMENT_UNAVAILABLE | PROVIDER_ERROR | OUTPUT_VALIDATION_FAILED | USAGE_UNAVAILABLE`。`M2ModelCallReconciliationStageV1` 恰为 `operation_prepare | attempt_prepare | resolution | input | provider_prepare | credential_authorize | dispatch_prepare | network_prepare | dispatch_mark | network_execute | provider_finalize | result_resource | structured_output | usage_commit | operation_settle`。在拿到 owner-confirmed Operation/Attempt pair 前发生的 invalid/reconciliation 以同码 `ModelDomainError` reject；pair 已确认后只能返回上述 terminal union。

**稳定错误：** start/terminal只重建 frozen safe `ModelDomainError{code,retry,recovery}`。factory raw dependency畸形、非 Model factory binding/plain copy唯一映射既有 `MODEL_INPUT_INVALID{retry:"never",recovery:"fix_input"}`；binding 已被 invalidate 时，无论 source 创建、new start 或 in-flight 在下一个 authority/Host 边界观察到，都唯一映射既有 `RECONCILIATION_REQUIRED{retry:"never",recovery:"reconcile"}`。`RUNTIME_NOT_READY` 不属于 029 Model failure union，只能由 01-026 public Runtime gate 在进入 Model 前返回。按 §8 逐码映射，不透传 foreign object/cause/context。Model error policy逐码为：input/option/tool/provider-invalid=`never/fix_input`，stale=`never/refresh_ref`，credential missing=`never/refresh_ref`，reauth=`after_reauth/reauthenticate`，attachment=`never/recompose_runtime`，credential/network/usage unavailable=`same_operation/reconcile`，cancel/timeout=`never/fix_input`，reconciliation=`never/reconcile`。安全 context 只含 bounded stage、exact refs 与 digests，不含 secret、正文、raw frame、request body、URL query、header、绝对路径或 owner raw error。

**Mock / 消费方：** production source 与 deterministic Mock/TestKit 运行同一 input/terminal/error/ordering conformance；Mock 只证明 Contract/状态机，不证明 Host secret、TLS、DNS/SSRF 或 OS sandbox。直接生产消费者为 `WO-ITEM-05-021` 与唯一 integration writer `WO-ITEM-01-026`；01-026 accepted 前 clean-installed package 继续稳定 unavailable。

**版本：** schema/source version `1`，design revision `28`；revision 18是完整产品行为baseline，revision 19追加internal core index topology，revision 20修正authority prepare/fingerprint循环及implementation review偏差，revision 21删除authorityDigest的mutable Effect并冻结Attempt双角色，revision 22闭合active/terminal durable dispatch receipt的Host-only checked-successor投影与恢复证据，revision 23补齐该receipt公式要求的source/Host 249-byte Attempt ID边界，revision 24分离pre-settle settlement intent与post-settle public terminal digest、消费CTR-128跨进程terminal replay并要求真实TS/Rust case runners，revision 25冻结authority-bound cancel intent、七方法/replay顺序与错误例外、completed singleton recovery和current metadata，revision 26补齐Usage digest duplicate与exact-ref uniqueness oracle及历史修订过去时，revision 27明确双ref同digest正例只属于failed/cancelled，revision 28只消费05-023 checkpoint并把Structured Output consumer改为zero-Function-specifier unknown-object seam；revision 27其余27-file candidate、public/API与状态机不变。改变 factory/input closed keys、两个schema resolver input/result、structured Contract output-direction relation、authority prepare/inspectBinding/recoverPrepared/complete input/result、stable authority binding/current Effect lineage、Effect lifecycle、Host四态/digest、trusted construction seam、opaque binding/lifecycle、terminal union/digest、failure/stage code闭集、七runtime role+两个schema role mapping、Operation anti-corruption或core index唯一投影均为 breaking；public/package 激活不属于本版本。`model_network_prepare_v1`内部M2十键variant不变：legacy七键逐字兼容，二者都保持schema version 1。

## 6. 行为与边界

### 6.1 closed factory、schema-bearing resolver、Model-owned authority Port 与 opaque process-local binding

`createM2ModelCallSourceV1` 唯一参数 `M2ModelCallFactoryDependenciesV1` 的 own enumerable data keys 恰为：

```ts
type M2ModelCallFactoryDependenciesV1 = Readonly<{
  schemaVersion: 1;
  runtimeBinding: M2AcceptedModelRuntimeBindingV1;
  operations: M2OperationSourceV1;
  resolution: Readonly<{
    resolve(input: ResolveModelInputV1): Promise<ModelResolutionReceiptV1>;
    prepareUse(input: ModelResolutionReceiptV1): Promise<ModelResolvedUseV1>;
  }>;
  modelInput: Pick<ModelInputService, "resolve">;
  toolSchemas: M2FrozenToolSchemaResolverPortV1;
  contractSchemas: M2StructuredOutputContractResolverPortV1;
  credential: Pick<CredentialAdminService, "authorizeUse">;
  resultResources: Pick<ProviderArtifactResultResourceWriterV1, "create">;
  usage: Pick<ProviderUsageTerminalSourceV1, "commit">;
  structuredOutput: Pick<StructuredOutputServiceV1, "finalize">;
}>;
```

`M2OperationSourceV1` 的 method set 恰为 `prepare,prepareAttempt,markDispatched,settleAttempt,markAttemptUnknown,cancel,replayTerminal`；`cancel`只投影accepted Session `OperationCommandPort.cancel`的prepared-Attempt terminal edge，`replayTerminal`只投影accepted CTR-ITEM-04-128只读use case，二者都不新增Session状态或写owner。`toolSchemas`与`contractSchemas` method set都恰为`resolve`。每个 nested dependency 同样必须是 exact plain own-data method object；factory 构造时逐一捕获 method + original receiver并冻结，不 `bind`、不在运行中重读、不接受 inherited/accessor/Proxy/extra/symbol key。Provider不是factory dependency：source从`resolution.prepareUse`的validated `ModelResolvedUseV1.providerUseLease.adapter` closed decode exact `descriptor,prepare,consume,cancel,finalize,classify`并捕获当次adapter+receiver。任何缺失/畸形 dependency在factory时、畸形adapter在start时抛`MODEL_INPUT_INVALID`，后续call=`0`。

两个schema resolver是Model-owned consumer Port；schema value仍由foreign owner生产：

```ts
interface M2FrozenToolSchemaResolverPortV1 {
  resolve(
    input: M2FrozenToolSchemaResolutionInputV1,
  ): Promise<M2FrozenToolSchemaResolutionResultV1>;
}

type M2FrozenToolSchemaResolutionInputV1 = Readonly<{
  schemaVersion: 1;
  sessionRef: ExactRef<"session">;
  bundle: M2FrozenModelToolBundleInputV1;
  tools: readonly Readonly<{
    ref: ExactRef<"tool">;
    name: string;
    description: string;
    inputSchemaFingerprint: `sha256:${string}`;
    outputSchemaFingerprint: `sha256:${string}`;
  }>[];
}>;

type M2FrozenToolSchemaResolutionResultV1 = Readonly<{
  schemaVersion: 1;
  bundleRef: ExactRef<"frozen-resource-bundle">;
  receiptDigest: `sha256:${string}`;
  capabilityContextDigest: `sha256:${string}`;
  toolDefinitions: readonly Readonly<{
    toolRef: ExactRef<"tool">;
    name: string;
    description: string;
    inputSchema: CompiledJsonSchemaV1;
    inputSchemaFingerprint: `sha256:${string}`;
    outputSchemaFingerprint: `sha256:${string}`;
    snapshotDigest: `sha256:${string}`;
    useDigest: `sha256:${string}`;
  }>[];
}>;

interface M2StructuredOutputContractResolverPortV1 {
  resolve(
    input: M2StructuredOutputContractResolutionInputV1,
  ): Promise<M2StructuredOutputContractResolutionResultV1>;
}

type M2StructuredOutputContractResolutionInputV1 = Readonly<{
  schemaVersion: 1;
  outputContract: ExactRef<"contract">;
}>;

type M2StructuredOutputContractResolutionResultV1 = Readonly<{
  schemaVersion: 1;
  outputContract: ExactRef<"contract">;
  compiledSchema: CompiledJsonSchemaV1;
  schemaFingerprint: `sha256:${string}`;
  definitionFingerprint: `sha256:${string}`;
}>;
```

Tool resolution input root恰为`schemaVersion,sessionRef,bundle,tools`四键；result root恰为`schemaVersion,bundleRef,receiptDigest,capabilityContextDigest,toolDefinitions`五键；每条definition恰八键。`createM2FrozenToolSchemaResolverV1` factory input恰`{schemaVersion:1,toolUse}`，`toolUse` exact method set=`resolveForUse`，production trusted root只可从accepted ITEM-14 `createToolFreezeService`捕获该方法与original receiver后构造这个一方法窄Port。adapter按caller frozen order对每个tool恰调用一次`resolveForUse({bundleRef,expectedReceiptDigest,sessionRef,resourceRef,capabilityContextDigest})`，operationRef exact absent；这明确把029的`M2FrozenModelToolBundleInputV1`限制为accepted **session-scoped** Tool bundle。ITEM-14可选operation-scoped freeze仍是owner能力，但029 input没有可验证的operation scope字段，故不得猜current Operation ref；operation-scoped owner receipt必须在resolver处closed拒绝，不得降级为metadata-only成功。resolver closed decode returned lease的bundle/receipt/resource/context/use digest、snapshot ref/fingerprint/live record与`CanonicalToolManifestV1`。它只取owner snapshot中的`id/title/inputSchema/outputSchema.schemaFingerprint`，并调用Kernel `validateCompiledJsonSchemaOutputV1`复验完整input schema；所有字段逐字匹配bundle entry和caller tool row后才投影。caller、fixture或Model不得提交`inputSchema`，也不得从fingerprint还原schema。

Contract resolution input root恰为`schemaVersion,outputContract`两键；result root恰为`schemaVersion,outputContract,compiledSchema,schemaFingerprint,definitionFingerprint`五键。`createM2StructuredOutputContractResolverV1` factory root exact keys=`schemaVersion,outputContractSchemas`，`outputContractSchemas`只按Model本地unknown一方法object closed校验：plain own enumerable data key恰为`resolve`且为function，构造时捕获method+original receiver。01-026 trusted composition以actual Contract Admin service构造accepted 05-023 resolver后object injection；029不改composition，也不import Function type证明provenance。adapter只把exact `{schemaVersion:1,outputContract}`交foreign `resolve`恰一次；success只closed decode exact五键，要求schemaVersion=1、same exact ref、Kernel `validateCompiledJsonSchemaOutputV1`通过、compiled schema fingerprint与外层schema fingerprint逐字一致、definition fingerprint为canonical sha256，再fresh-copy/freeze为既有M2 result。Model不得读definition/limits、调用或捕获get/compiler、维护第二schema reader/canonicalizer/fingerprint lookup，也不得有任何Function module specifier，包括static value/type、export-from、`importType`、dynamic import与`require`。

foreign failure只closed读取own enumerable safe三元组`code,retry,recovery`。exact `OUTPUT_CONTRACT_STALE/never/refresh_ref`唯一映射`MODEL_INPUT_RESOURCE_STALE`；其他accepted三元组`OUTPUT_CONTRACT_RESOLVER_INVALID/never/recompose_runtime`、`OUTPUT_CONTRACT_INPUT_INVALID/never/fix_input`、`OUTPUT_CONTRACT_RELATION_MISMATCH/never/reconcile`及unknown/malformed/hostile throw统一映射`M2_SCHEMA_OWNER_RELATION_MISMATCH`，由owner-confirmed pair进入`reconciliation_required/input`。不读取或泄漏message/stack/cause/raw body；所有failure的Provider prepare/credential/authority/network=0。

`toolSchemas.resolve`只在frozenTools present时调用一次，frozenTools absent时Provider definitions exact `[]`且resolver call=0；resolver result数量、顺序、refs/names/descriptions、四类fingerprint/digest或schema closed shape任一漂移=`MODEL_TOOL_DEFINITION_STALE`，Provider prepare=0。`contractSchemas.resolve`只在`native_required|validated_json`时调用一次，`none`时structured request exact `{kind:"none"}`且resolver call=0；exact Contract missing/stale=`MODEL_INPUT_RESOURCE_STALE`，`direction:"input"`、其他malformed relation或unknown owner outcome在owner-confirmed pair后=`reconciliation_required/input`，Provider prepare/credential/authority/network=0。successful result按值fresh-copy/freeze后才能进入canonical Provider request；resolver object identity、fixture expected或caller fingerprint都不是schema authority。

两个adapter的foreign predecessor均已关闭：ITEM-14 `WO-ITEM-14-001/002`已accept完整manifest与durable `resolveForUse`，ITEM-05 `WO-ITEM-05-023`已accept output Contract owner resolver并形成checkpoint `cf1c73f1`。若实现发现accepted resolver不能按上述exact input/output工作，立即保持`ready/blocked`并回到Contract设计；不得恢复Function import、在029读Store、放宽DTO或伪造schema绕过。

Model-owned authority Port revision 14 exact methods恰为`prepare,inspectBinding,recoverPrepared,complete`。stable Host row identity只用`authorityBindingRef/digest`；`originalPreparedEffectRef/currentEffectRef`是分离的Effect owner lineage facts，不参与Host row key。current exact `effectRef`仍必须进入existing Host execute request，但只用于accepted Fence/Effect live-check，绝不能替代stable binding定位。`inspectBinding/recoverPrepared/complete`不接Host observation、dispatch receipt或callback结果：

```ts
type M2ModelNetworkAuthorityPreparationInputV1 = Readonly<{
  schemaVersion: 1;
  currentAttempt: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    state: "prepared";
  }>;
  target: Readonly<{ kind: "network"; origin: string }>;
  request: Readonly<{
    adapterRef: ExactRef<"provider-adapter">;
    routeProfileRef: ExactRef<"model-network-route-profile">;
    networkRequestDigest: `sha256:${string}`;
    requestBodyDigest: `sha256:${string}`;
    credentialRef: ExactRef<"credential">;
    credentialUseTokenRef: string;
    credentialAuthorizationReceiptDigest: `sha256:${string}`;
    hostCapabilityDigest: `sha256:${string}`;
    expiresAtMs: number;
  }>;
  dispatch: Readonly<{
    idempotencyKey: string;
  }>;
}>;

interface M2ModelNetworkAuthorityPreparationPortV1 {
  prepare(
    input: M2ModelNetworkAuthorityPreparationInputV1,
  ): Promise<M2ModelNetworkAuthorityPreparationResultV1>;
  inspectBinding(
    input: M2ModelNetworkAuthorityBindingInspectionInputV1,
  ): Promise<M2ModelNetworkAuthorityBindingInspectionResultV1>;
  recoverPrepared(
    input: M2ModelNetworkAuthorityPreparedRecoveryInputV1,
  ): Promise<M2ModelNetworkAuthorityPreparedRecoveryResultV1>;
  complete(
    input: M2ModelNetworkAuthorityCompletionInputV1,
  ): Promise<M2ModelNetworkAuthorityCompletionResultV1>;
}

type M2ModelNetworkAuthorityBindingInspectionInputV1 = Readonly<{
  schemaVersion: 1;
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
}>;

type M2ModelNetworkAuthorityBindingInspectionResultV1 = Readonly<{
  schemaVersion: 1;
  kind: "binding";
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
  authorityBindingDigest: `sha256:${string}`;
  attemptRef: ExactRef<"attempt">;
  sandboxLeaseRef: ExactRef<"sandbox-lease">;
  policyReceiptRef: ExactRef<"policy-receipt">;
  originalPreparedEffectRef: ExactRef<"effect">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  dispatchFingerprint: `sha256:${string}`;
  phase: "bound" | "claimed" | "dispatching_ambiguous" | "known_not_dispatched" | "active" | "terminal" | "unknown";
  receiptDigest: `sha256:${string}`;
  storeRevision: number;
}>;

type M2ModelNetworkAuthorityPreparedRecoveryInputV1 = Readonly<{
  schemaVersion: 1;
  currentAttempt: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    state: "prepared";
  }>;
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
  originalPreparedEffectRef: ExactRef<"effect">;
  currentEffectRef: ExactRef<"effect">;
}>;

type M2ModelNetworkAuthorityPreparedRecoveryResultV1 = Readonly<{
  schemaVersion: 1;
  kind: "bound_known_not_dispatched";
  attemptRef: ExactRef<"attempt">;
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
  authorityBindingDigest: `sha256:${string}`;
  sandboxLeaseRef: ExactRef<"sandbox-lease">;
  policyReceiptRef: ExactRef<"policy-receipt">;
  originalPreparedEffectRef: ExactRef<"effect">;
  currentEffectRef: ExactRef<"effect">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  dispatchFingerprint: `sha256:${string}`;
  receiptDigest: `sha256:${string}`;
  storeRevision: number;
}>;

type M2ModelNetworkAuthorityCompletionInputV1 = Readonly<{
  schemaVersion: 1;
  currentAttempt: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    state: "dispatched" | "unknown" | "cancelled";
  }>;
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
  authorityBindingDigest: `sha256:${string}`;
  originalPreparedEffectRef: ExactRef<"effect">;
  currentEffectRef: ExactRef<"effect">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  dispatchFingerprint: `sha256:${string}`;
  idempotencyKey: string;
}>;

type M2ModelNetworkAuthorityCompletionResultV1 =
  | Readonly<{
      schemaVersion: 1;
      kind: "settled";
      outcome: "succeeded" | "failed";
      currentEffectRef: ExactRef<"effect">;
      effectReceiptRef: ExactRef<"effect-receipt">;
      storeRevision: number;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "reconciliation_required";
      currentEffectRef: ExactRef<"effect">;
      storeRevision: number;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "error";
      reasonCode: "LIFECYCLE_RELATION_INVALID" | "LIFECYCLE_OUTCOME_UNKNOWN";
    }>;
```

prepared recovery root恰`schemaVersion,currentAttempt,authorityBindingRef,originalPreparedEffectRef,currentEffectRef`五键，success恰十三键；completion root恰九键，`settled/reconciliation_required/error` output分别恰`6/4/3`键。两条路径都先以stable ref调用§6.1 `inspectBinding`取得stored digest/original lineage，再验证输入original/current Effect关系；Host row只按stable binding ref定位并逐字比stored digest。current Effect ref只进入Effect owner use case与Host live-check，不参与row lookup。全部拒绝extra/symbol/accessor/inherited/Proxy，`storeRevision`必须为safe positive integer。

`currentAttempt`四键、`target`两键、`request`九键、`dispatch`一键均为closed plain own-data object；029先用CTR-092 Operation算法证明current pair，再canonicalize network target并验证request facts间的accepted resolution/credential/route/body关系，最后只把canonical idempotency key交authority。caller、factory caller与provider adapter均不能提交或覆盖fingerprint；唯一`dispatchFingerprint`必须由authority producer在取得Fence与guard事实后计算并返回，Model再以同一owner函数重算核对。Port result closed union恰为：

```ts
type M2ModelNetworkAuthorityPreparationResultV1 =
  | Readonly<{
      schemaVersion: 1;
      kind: "authorized";
      sandboxLeaseRef: ExactRef<"sandbox-lease">;
      policyReceiptRef: ExactRef<"policy-receipt">;
      authorityBindingRef: ExactRef<"model-network-authority-binding">;
      authorityBindingDigest: `sha256:${string}`;
      originalPreparedEffectRef: ExactRef<"effect">;
      currentEffectRef: ExactRef<"effect">;
      dispatchFenceRef: ExactRef<"dispatch-fence">;
      dispatchFingerprint: `sha256:${string}`;
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "deny";
      reasonCode: "HARD_DENY_MATCHED" | "POLICY_RULE_DENY" | "POLICY_DEFAULT_DENY" | "POLICY_APPROVAL_DISABLED";
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "ask";
      reasonCode: "POLICY_RULE_ASK";
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "unavailable";
      reasonCode: "POLICY_RECEIPT_UNAVAILABLE" | "SANDBOX_UNAVAILABLE" | "EFFECT_UNAVAILABLE" | "FENCE_UNAVAILABLE" | "HOST_CAPABILITY_MISSING";
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "error";
      reasonCode: "AUTHORITY_INPUT_INVALID" | "AUTHORITY_RELATION_INVALID" | "AUTHORITY_OUTCOME_UNKNOWN";
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>;
```

所有variant拒绝extra/symbol/accessor/inherited/Proxy；`authorized`恰为十二键，其他variant恰为五键。`authorityBindingRef`由Model identity factory唯一派生：`id="m2authority."+HEX(SHA256(UTF8("prologue-m2-model-authority-binding-ref-v1\0") || FRAME(dispatch.idempotencyKey)))`、revision=`1`；caller/provider不能提交。01-026在取得Sandbox/Policy、revision-1 original prepared Effect、planned Fence与target后，以accepted owner函数计算guard及唯一dispatch fingerprint，再把binding ref、该fingerprint与四owner refs提交Host durable bound；durable bind前不得authorize/begin-dispatch。Effect authorize与begin-dispatch只接受owner返回的successor exact ref；authorized result同时返回stable binding ref/digest、original prepared ref、begin-dispatch owner返回的current dispatching ref及stored唯一fingerprint，不能用revision arithmetic重建。Model-visible `authorityDigest` authorized preimage固定为`[1,"authorized",currentAttempt,targetFingerprint,request,{idempotencyKey},authorityBindingRef,authorityBindingDigest,originalPreparedEffectRef,sandboxLeaseRef,policyReceiptRef,dispatchFenceRef,dispatchFingerprint]`；mutable `currentEffectRef`不进入preimage，只由owner lineage exact relation核验。其他variant仍用一键`dispatch`且不含不存在的fingerprint。任一binding/fingerprint/current lineage drift=`AUTHORITY_RELATION_INVALID`。

guard与network preparation receipt的`effectRef`字段都固定使用`originalPreparedEffectRef`这一stable lineage root；authority producer与Model分别调用accepted `computeModelNetworkGuardDigestV1`，再以`originalPreparedAttemptRef`、returned Fence、network request digest、guard调用accepted `computeModelNetworkDispatchFingerprintV1`，结果必须逐字等于authorized/stored fingerprint。Host execute二十一键中的`effectRef`仍使用owner-confirmed current dispatching successor，只做live-check；它不进入guard、fingerprint、receipt、authorityDigest、stable binding key或immutable binding digest。这样mutable Effect revision推进不会产生第二fingerprint或第二stable摘要，也不会削弱执行前的current lineage检查。

`complete`永远用`authorityBindingRef`定位Host row并比对stored `authorityBindingDigest`；`originalPreparedEffectRef/currentEffectRef`只进入Effect owner inspect/transition。producer要求两ref同id、original revision=`1`，并以owner lineage inspector证明current ref/state/session/operation/inputHash及state-specific Policy/Fence/terminal refs；Host不得用stored Effect ref冒充该证明。citation preimage加入stable binding ref/digest，并使用owner-confirmed dispatching Effect citation ref，保持response-loss/restart byte-identical。

normal dispatched/unknown分支中，known inspection调用accepted settle，unknown调用require-reconciliation，later-known调用reconcile-settle；每个owner mutation返回的successor exact ref立即成为下一次`currentEffectRef`，source local context只传递owner返回值，不持久化第二pointer。restart由lineage inspector从Effect owner row取得current exact ref。prepared-bound cancelled分支依据该owner-confirmed state：prepared terminal cancel；authorized用owner返回ref resume begin-dispatch再settle；dispatching直接settle；terminal只same citation replay。Host row中的original ref只做immutable relation，不作current ref。其余cleanup/terminal前置不变。

Effect current exact ref由accepted Effect owner的同一row投影，不由Host dispatch row或revision arithmetic猜测。foreign predecessor `WO-ITEM-10-011`唯一生产窄只读`EffectCurrentLineagePortV1`：factory `createEffectCurrentLineagePortV1({store,runtimeOwner})`归ITEM-10 application owner，method set恰为`inspectCurrent`；method input恰`{schemaVersion:1,originalPreparedEffectRef}`，success恰`{schemaVersion:1,originalPreparedEffectRef,currentEffectRef,state,sessionRef,operationRef,inputHash,policyReceiptRef?,fenceRef?,terminalReceiptRef?,storeRevision}`。只有该owner实现可在内部按original id读取accepted Effect row/codec并复用owner decoder；要求original revision=`1`、loaded id相同、owner/envelope/record/current ref逐字一致，并按accepted `prepared|awaiting-approval|authorized|dispatching|succeeded|failed|reconciliation-required|denied|cancelled` presence规则closed投影。029直接消费这个accepted owner result，只额外核对original/current same id、Session/Operation及authority cross-owner relation；不得在`m2-model-call-source.ts`复制state-specific optional presence表或读Effect row/codec。它不调用list/latest、不能按revision加一、不写Effect、不创建第二row/codec/state machine；missing/invalid沿用owner `EFFECT_NOT_FOUND|EFFECT_INVALID`，029在Model边界唯一映射`AUTHORITY_RELATION_INVALID`。01-026只调用该accepted factory并捕获Port，不import Effect codec/decoder、不直读Atomic Store row。因此这是Effect owner use case，不是composition或Host自证。

`createM2AcceptedModelRuntimeBindingV1` 只接 exact `{schemaVersion,runtimeIdentity,verifiedHostIdentity,modelNetworkHost,authorityPreparation,effectLineage}`。它只做可实现的局部工作：closed decode/copy两个identity，一次捕获Host Port `prepare/execute/inspect/cancel`、authority Port `prepare/inspectBinding/recoverPrepared/complete`与Effect lineage Port `inspectCurrent`的own-data methods + original receiver，以后不重读raw object。模块私有`unique symbol` brand、active `WeakSet`与payload `WeakMap`共同构造opaque `M2AcceptedModelRuntimeBindingV1`；对外对象只有enumerable `schemaVersion:1`，raw identity/Port不作为可复制或可替换字段暴露。`createM2ModelCallSourceV1`只接受active WeakSet member并从WeakMap取得captured payload；spread、structured clone、plain copy、type cast、Proxy或跨module伪造不是WeakSet member，稳定`MODEL_INPUT_INVALID`且Model/Host/authority call=0。post-factory替换raw Port/method/identity不会影响captured payload。本factory不宣称验证`VerifiedHostIdentity`与任一Port来自同一handshake；该关系只由01-026 trusted construction root by construction保证。

01-026的trusted construction root不接public caller的Port、identity或binding；它在一个validated ready Host attachment的同一个同步构造scope内，从局部变量把`RuntimeIdentity + VerifiedHostIdentity + accepted feature Ports`一次交给binding factory，不序列化、缓存或从caller重建这些raw inputs。`effectLineage`必须来自accepted `createEffectCurrentLineagePortV1`，不得由01 callback/Mock/raw Store替代。binding在attachment失败、Host quarantine、Runtime stopping开始或detach时先由`invalidateM2AcceptedModelRuntimeBindingV1`从active WeakSet失效；失效不可逆。01-026 Runtime gate已关闭的new public call在进入Model前返`RUNTIME_NOT_READY`；如果调用与关gate竞态并已进入03，source creation/new start/in-flight下一authority/Host边界统一`RECONCILIATION_REQUIRED`。restart/re-handshake必须创建新Runtime instance与新binding，旧binding不能恢复、序列化或再次激活。029负责以上局部验收与每次start live check；production construction/path/lifecycle由01-026唯一装配。

citation算法exact为`sha256(UTF8("prologue-m2-model-network-effect-receipt-v1\0") || FRAME(encodeCanonicalJsonValueV1(preimage).bytes))`，FRAME为4-byte unsigned big-endian length，encoder limits exact=`{maxDepth:6,maxNodes:128,maxObjectProperties:16,maxArrayItems:16,maxStringUtf8Bytes:4096,maxCanonicalBytes:32768}`；id去`sha256:`前缀后拼`m2effectreceipt.`，revision固定1。

### 6.1 production durable dispatch inspection owner

唯一production四态与prepared-authority binding owner固定为`crates/prologue-storage/src/model_network_dispatch.rs`的`model_network_dispatch_claims` row；`crates/prologue-host-tauri/src/model_network.rs`只在既有`model_network_inspect_v1`增加三个closed operation分支，并让既有`model_network_prepare_v1`接受两个互斥closed variant：legacy七键逐字不变；M2 exact key order为`schemaVersion,attemptRef,routeKey,profileRef,networkRequestDigest,guardDigest,receiptDigest,authorityBindingRef,authorityBindingDigest,dispatchFingerprint`。exact key set本身是唯一discriminator，不新增`operation/kind/mode`字段，不接受八/九键、十一键、任一extra或混合variant。不得新增第五个Model command、capability、ACL或bridge method；composition callback、citation、dispatch ref、consumer、fixture和Memory/Mock都不能生产四态或digest。`packages/sdk/src/model/adapters/tauri-model-network.ts#createTauriModelNetworkDurableDispatchAuthorityPortV1`只固定调用同一bridge的`modelNetworkInspect`，closed decode以下三种request/response，不接受native/callback/status producer注入。

existing inspect command的M2 request union exact为：bind=`{schemaVersion:1,operation:"bind_prepared_authority",authorityBindingRef,attemptRef,sandboxLeaseRef,policyReceiptRef,originalPreparedEffectRef,dispatchFenceRef,dispatchFingerprint}`；binding bootstrap=`{schemaVersion:1,operation:"inspect_authority_binding",authorityBindingRef}`；dispatch inspect=`{schemaVersion:1,operation:"inspect_dispatch",authorityBindingRef,authorityBindingDigest}`。adapter Port exact methods为`bindPrepared,inspectBinding,inspect`；original Runtime的authority `prepare`可调用三者，prepared/active/terminal/unknown的normal与restart recovery都必须先调用`inspectBinding`，再用其stored digest调用`inspect`或`complete`。new Runtime只可调用`inspectBinding|inspect`，Model caller无bind/dispatch/settle/execute mutation method。Tauri handler始终先验证current transport的attested `ownerDigest`与Host epoch；current Runtime只用于original mutation authorization，不能进入stable lookup identity。`originalPreparedEffectRef`只在bind时成为immutable lineage fact；authorized/dispatching/terminal successor ref不写row、不产生第二key/digest，但current exact successor `effectRef`仍进入execute request供Fence/Effect live-check。

`authorityBindingRef` closed grammar固定为`{kind:"model-network-authority-binding",id:"m2authority."+64 lowercase hex,revision:1}`；Host lookup key恰为attested `ownerDigest + authorityBindingRef.id + authorityBindingRef.revision`，不存在第二row/key、attempt latest/list或digest预知入口。`inspectBinding`不要求caller提供digest、Attempt、Effect、status、reason或revision；它只以exact stable ref读取唯一row，返回exact十三键`{schemaVersion:1,kind:"binding",authorityBindingRef,authorityBindingDigest,attemptRef,sandboxLeaseRef,policyReceiptRef,originalPreparedEffectRef,dispatchFenceRef,dispatchFingerprint,phase,receiptDigest,storeRevision}`。`phase`闭集恰为`bound|claimed|dispatching_ambiguous|known_not_dispatched|active|terminal|unknown`；safe snapshot按同一row revision原子读取，不能由caller字段拼装。malformed ref/request=`MODEL_INPUT_INVALID`；attested owner下missing或foreign owner一律`MODEL_NETWORK_NOT_FOUND`且不泄露另一owner存在性；duplicate/half-row/corrupt=`MODEL_NETWORK_UNAVAILABLE`；stored immutable relation或digest畸形=`MODEL_NETWORK_MISMATCH`；malformed response=`HOST_RESPONSE_INVALID`；transport/response loss=`HOST_TRANSPORT_UNAVAILABLE`，不得降格为missing或合成phase/digest。

```text
authorityBindingDigest = SHA256(
  UTF8("prologue-model-network-authority-binding-v1\0")
  || FRAME(ownerDigest)
  || FRAME("authority-binding") || FRAME(authorityBindingRef.id) || FRAME(decimal(authorityBindingRef.revision))
  || FRAME("original-effect") || FRAME(originalPreparedEffectRef.id) || FRAME(decimal(originalPreparedEffectRef.revision))
  || FRAME("sandbox-lease") || FRAME(sandboxLeaseRef.id) || FRAME(decimal(sandboxLeaseRef.revision))
  || FRAME("policy-receipt") || FRAME(policyReceiptRef.id) || FRAME(decimal(policyReceiptRef.revision))
  || FRAME("dispatch-fence") || FRAME(dispatchFenceRef.id) || FRAME(decimal(dispatchFenceRef.revision))
  || FRAME(dispatchFingerprint)
)
```

所有`FRAME(x)=u32be(UTF8(x).byteLength)||UTF8(x)`；decimal是无前导零positive safe integer。`authorityBindingRef`按§6的Model identity factory公式由same caller idempotency key稳定派生，revision恒`1`；`bindPrepared`只允许current original Runtime创建或same-input replay，且original prepared Attempt ID必须是UTF-8 `1..249` bytes、revision必须在`1..2_147_483_646`，以保证`mndisp:` receipt ID与唯一direct successor仍是合法ExactRef；250-byte ID或max revision输入都在row mutation前fail closed。在单个`BEGIN IMMEDIATE`内写immutable `bound@1`并返回stored ref/digest，且token consume/DNS/socket/write=`0`。row exact二十四列为`owner_digest,runtime_instance,attempt_id,attempt_revision,dispatch_fingerprint,effect_id,effect_revision,dispatch_fence_id,dispatch_fence_revision,authority_binding_id,authority_binding_revision,authority_binding_digest,status,state_revision,terminal,reason_code,receipt_digest,host_instance_epoch,created_at_ms,updated_at_ms,sandbox_lease_id,sandbox_lease_revision,policy_receipt_id,policy_receipt_revision`；`effect_id/effect_revision`永远表示original prepared Effect revision 1。PK仍为`(owner_digest,runtime_instance,attempt_id,attempt_revision)`；唯一新增partial unique index恰为`UNIQUE(owner_digest,authority_binding_id,authority_binding_revision) WHERE authority_binding_id IS NOT NULL AND authority_binding_revision IS NOT NULL`。same row全部immutable fields相同才replay，任一漂移=`IdempotencyConflict`；不得为live Attempt/current Effect另建row、column、alias或index。

`inspectBinding`只按`owner_digest+authorityBindingRef`精确读唯一original row并返回上述stored safe snapshot；它对所有七个row phase都合法，纯读且不执行`active→unknown`。若phase为`bound|claimed|known_not_dispatched`，后续带stored digest的`inspect`才投影outward `known_not_dispatched`；若为`dispatching_ambiguous|active|terminal|unknown`，同样由后续`inspect`投影四态，不能由bootstrap response自行冒充最终dispatch observation。missing row=`MODEL_NETWORK_NOT_FOUND`；这只证明binding transaction未commit。因为Effect authorize严格晚于confirmed bound，missing时Effect不能是authorized/dispatching；同一idempotency keys可重放尚未提交的Policy/Sandbox/Fence/prepared Effect步骤后重新尝试bind，不能重做已commit binding。inspection response-loss不能当missing。same ref retry幂等；并发mutation可使下一次snapshot单调前进，但每个response都必须是单row/revision自洽快照，禁止caller按旧新字段拼接。normal dispatched、active/terminal/unknown restart与prepared-cancelled recovery都先用同一个stable ref命中同一row，再以stored digest进入dispatch inspection/complete。

M2 network prepare不再创建row。JS `compilePrepare`对legacy七键保持既有projection，对M2十键closed-copy三项additive authority facts；Rust `decode_prepare`先按完整key set区分两个variant。legacy variant沿既有process-private行为且不得触碰durable row；M2 variant的`attemptRef`固定为`originalPreparedAttemptRef`。它在创建process-local preparation前，凭transport attested `ownerDigest + current runtimeInstance + authorityBindingRef`直接读取唯一row，要求exact `bound@1`，从stored immutable columns重算并核对`authorityBindingDigest`，再逐字核对original prepared Attempt + dispatchFingerprint与row；foreign runtime/missing/corrupt/non-bound/digest drift全部fail closed。它不得scan Attempt、不查latest/list、不按revision或其他字段启发式选row，也不得把missing legacy row当合法M2 prepare。只有全部断言通过才复用既有mint/snapshot逻辑；同scope replay还须十键authority facts逐字相同。markDispatched applied后，execute DTO exact own-data key order仍为二十一键：`schemaVersion,attemptRef,ref,networkRequestDigest,guardDigest,receiptDigest,dispatchFingerprint,authorityBindingRef,authorityBindingDigest,useTokenRef,credentialRef,sandboxLeaseRef,policyReceiptRef,effectRef,dispatchFenceRef,targetFingerprint,connectTimeoutMs,idleTimeoutMs,totalTimeoutMs,requestBodyDigest,body`，但其中`attemptRef`换成owner-confirmed live dispatched direct successor。JS `EXECUTE_KEYS`、Rust `decode_execute`/`ExecuteRequest`与fixture逐字一致；missing/extra/old 19-key、symbol/accessor/inherited/Proxy或malformed binding/digest均在token/DNS/socket/write前`MODEL_INPUT_INVALID`。这是internal JS→existing Host command的lockstep breaking wire revision，不改变schemaVersion、`model_network_execute_v1` command、capability、ACL、bridge method、public API或API Report。

二十一键中的`attemptRef`是`markDispatched(applied)` owner receipt返回的live current dispatched ref；existing current exact `effectRef`只供accepted Fence/Effect live-check，新增`authorityBindingRef+authorityBindingDigest`只供durable dispatch row lookup/CAS。Host closed validation顺序固定：先以attested owner + stable ref唯一取row并逐字比stored digest；再要求stored original revision可checked-add one、request Attempt与stored original prepared Attempt `kind+id`相同且revision恰为该checked successor，并验证Sandbox、Policy、Fence、dispatchFingerprint等immutable facts等于row；再要求`effectRef.id===originalPreparedEffectRef.id`；最后由`crates/prologue-host-tauri/src/lib.rs`现有touch owner对current exact Effect revision执行Fence/Effect active assertion。Attempt successor arithmetic只由Host核对accepted mark-dispatched direct-successor Contract，Model必须消费owner returned ref而不得自行加一；Effect successor revision可由accepted Effect/Fence owner认可，Host不得要求它等于original revision 1。任一overflow、id/revision/relation drift或live-check失败均在外网写前fail closed。live Attempt/Effect不参与row key、binding digest或row rewrite。row内original `runtime_instance+prepared Attempt ref`约束prepare与stable dispatch authority；restart/new Runtime只能以stable binding发inspection，不能获得原mutation authority。

`sqlite.rs`只负责fresh DDL与open-time upgrade，三条路径都在既有`SQLITE_OPEN_DDL_OWNER`的**一个**`BEGIN IMMEDIATE` transaction内完成后才commit：fresh database直接创建exact二十四列/PK/one partial index，禁止先commit legacy六列再二次upgrade；legacy exact六列/PK open只以`ALTER TABLE ADD COLUMN`追加十八个nullable M2列、创建唯一partial index并在同transaction复核exact current schema；current exact二十四列/PK/one index open只复核不改写。旧`claimed|dispatching_ambiguous` row保留为全部M2列NULL的legacy row，不能成为binding/四态证据；未知列/PK/index、half-upgrade或DDL failure整事务rollback并closed为`STORAGE_CORRUPT|STORAGE_UNAVAILABLE`，command handler不得机会式迁移。

`model_network_dispatch.rs`是唯一row read/mutation owner。crate-private surface固定为`bind_prepared_authority`、M2 prepare使用的exact-bound assertion、`inspect_authority_binding`、既有`claim_dispatch`、既有`promote_dispatch_ambiguous`、`mark_dispatch_known_not_dispatched`、`mark_dispatch_active`、`settle_dispatch_terminal`、`mark_dispatch_unknown`与`inspect_dispatch`；Host handler不得直接SQL。exact-bound assertion只接transport owner/current runtime、stable binding ref/digest、Attempt与dispatch fingerprint，按stable ref direct lookup且只接受`bound@1`。mutation接`owner_digest,original_runtime_instance,authority_binding_id,authority_binding_revision,authority_binding_digest,expected_state_revision`和该transition唯一新增fact；`inspect_authority_binding`只接owner + stable binding ref，`inspect_dispatch`只接owner、stable binding ref/digest与current attested Host epoch。binding与receipt digest只能由此owner在transaction内计算/存储，Host handler与JS不得复算或覆盖。每次bind replay、exact-bound assertion、binding/dispatch inspect与transition都必须用stored immutable columns重算binding digest并对比stored column后才返回或CAS。

internal durable transition只允许`bound@1 → claimed@2 → dispatching_ambiguous@3 → known_not_dispatched@4 | active@4 → terminal@5 | unknown@5`；exact phase validation要求所有M2 immutable列与binding/receipt digest present且canonical，`bound@1|claimed@2|known_not_dispatched@4|active@4`的`terminal/reason_code`均NULL，`dispatching_ambiguous@3`只允许`terminal=NULL,reason_code=DISPATCH_STATE_AMBIGUOUS`，`terminal@5`只允许`terminal=ended|failed|cancelled,reason_code=NULL`，`unknown@5`只允许`terminal=NULL,reason_code=HOST_RESTARTED|STREAM_STATE_LOST|HOST_CONTRACT_VIOLATION|DISPATCH_STATE_AMBIGUOUS`；`host_instance_epoch`始终present并只由accepted mutation更新。`active@4|terminal@5`还要求stored original Attempt revision可checked-add one；该phase本身证明同一Host execute command已验证owner-returned direct successor，允许inspection投影receipt但不创造Session/Attempt authority。每步用`WHERE owner_digest=? AND authority_binding_id=? AND authority_binding_revision=? AND authority_binding_digest=? AND status=? AND state_revision=?` CAS，winner恰一，same target replay返回stored row，different target/terminal conflict fail closed。`bound|claimed|known_not_dispatched` outward=`known_not_dispatched`；`dispatching_ambiguous` outward=`unknown/DISPATCH_STATE_AMBIGUOUS`；`terminal` outward=`dispatched_terminal`且terminal闭集`ended|failed|cancelled`。

`inspect_dispatch`是唯一允许new Runtime触发的owner-internal mutation：若loaded row=`active@4`且stored `host_instance_epoch != current attested host_instance_epoch`，owner在同一transaction执行exact CAS `WHERE owner_digest=? AND authority_binding_id=? AND authority_binding_revision=? AND authority_binding_digest=? AND status='active' AND state_revision=4 AND host_instance_epoch=?`，写`unknown/HOST_RESTARTED@5`并同时写revision-14 receipt digest。caller不能提交expected revision、old/new epoch、status、reason或terminal。并发winner恰一；loser reload后返回同一个stored unknown，或在terminal CAS先胜时返回terminal。CAS commit response-loss时retry同一inspection只读stored `unknown@5`及同一digest；Host再次restart仍返回same row，不重复递增。same epoch active只读返回active。这个transition是durable Host dispatch owner依据attested epoch的reconciliation，不是new Runtime/Model caller写权；new Runtime仍只有inspection request，无execute/settle authority。

Host在可能写request byte前先durable active，在明确zero-byte退出时写known-not-dispatched，在明确stream/end/failure/cancel winner后写terminal；任何commit response-loss、malformed/legacy half-row或不能证明winner只给unknown或closed error。execute返回的`dispatchReceiptRef`只能从owner-confirmed live dispatched Attempt投影为`{kind:"model-network-dispatch",id:"mndisp:"+current_attempt_id,revision:current_attempt_revision}`。active/terminal durable inspection必须byte-exact投影同一值，但事实源只可为validated phase + stored original Attempt的checked successor：`{kind:"model-network-dispatch",id:"mndisp:"+stored_attempt_id,revision:checked(stored_attempt_revision+1)}`。它只是Host receipt identity，不是Attempt authority，不能单独定位state，也不能让Model恢复current Attempt；Model必须用Session owner current ref逐字段核对该receipt。row transition/inspection的Host-owned `receiptDigest`仍从stored immutable original prepared Attempt计算：

```text
receiptDigest = SHA256(
  UTF8("prologue-model-network-dispatch-receipt-v1\0")
  || FRAME(ownerDigest) || FRAME(runtimeInstanceId)
  || FRAME("attempt") || FRAME(attempt_id) || FRAME(decimal(attempt_revision))
  || FRAME("authority-binding") || FRAME(authority_binding_id) || FRAME(decimal(authority_binding_revision))
  || FRAME(authorityBindingDigest)
  || FRAME("original-effect") || FRAME(effect_id) || FRAME(decimal(effect_revision))
  || FRAME("dispatch-fence") || FRAME(dispatch_fence_id) || FRAME(decimal(dispatch_fence_revision))
  || FRAME(dispatchFingerprint)
  || FRAME(outwardStatus) || FRAME(terminal-or-"none")
  || FRAME(reasonCode-or-"none") || FRAME(decimal(state_revision))
)
```

inspection output仍为exact closed union：`known_not_dispatched{schemaVersion,status,receiptDigest,storeRevision}`、`active{schemaVersion,status,dispatchReceiptRef,receiptDigest,storeRevision}`、`dispatched_terminal{schemaVersion,status,dispatchReceiptRef,terminal,receiptDigest,storeRevision}`、`unknown{schemaVersion,status,reasonCode,receiptDigest,storeRevision}`；key数`4/5/6/6`，`storeRevision===state_revision`。active/terminal `dispatchReceiptRef`必须按上段checked-successor公式投影；stored revision overflow、wrong id/prefix、phase/presence不变量或Session owner cross-check漂移均不得降格为known/unknown，分别由Host closed为`MODEL_NETWORK_UNAVAILABLE|MODEL_NETWORK_MISMATCH`、由Model进入reconciliation。reason闭集`HOST_RESTARTED|DISPATCH_STATE_AMBIGUOUS|STREAM_STATE_LOST|HOST_CONTRACT_VIOLATION`。invalid input=`MODEL_INPUT_INVALID`，missing=`MODEL_NETWORK_NOT_FOUND`，immutable mismatch=`MODEL_NETWORK_MISMATCH`，foreign transport authority=`MODEL_NETWORK_AUTHORITY_INVALID`，SQLite unavailable/corrupt/legacy half-row=`MODEL_NETWORK_UNAVAILABLE`，wire malformed=`HOST_RESPONSE_INVALID`，transport loss=`HOST_TRANSPORT_UNAVAILABLE`。

prepared-bound restart恢复顺序唯一：Session replay/no-change投影current prepared Attempt后，source以same caller idempotency key只重建`authorityBindingRef`，先调用captured `authority.inspectBinding({schemaVersion:1,authorityBindingRef})`取得stored `authorityBindingDigest+originalPreparedEffectRef`及immutable refs，再以stored original ref调用`effectLineage.inspectCurrent`取得owner-confirmed current exact ref，最后把stable binding + stored original/current Effect refs交`authority.recoverPrepared`。legacy Host preparation inspect不能出现在该链。若它返回bound，source不得再authority prepare、network prepare、markDispatched或execute。Model以pre-settle current pair、accepted reason/evidence和stored binding facts调用唯一`computeM2ModelCallSettlementIntentFingerprintV1`，按§2.6 authority-bound cancel exact preimage计算opaque `terminalFingerprint`，再调用Session owner `cancel({operationRef,attemptRef,terminalFingerprint,reasonCode:"model-authority-bound-not-dispatched",idempotencyKey})`；public terminal helper不得出现在该command构造路径。key固定为`"m2.bound-cancel."+HEX(SHA256(UTF8("prologue-m2-model-bound-cancel-v1\0") || FRAME(authorityBindingDigest) || FRAME(operationRef.id) || FRAME(attemptRef.id)))`。只有owner receipt按§7证明current cancelled pair后，才用同一stable binding及lineage inspector refreshed current ref调用`authority.complete`清理Effect/Fence/Sandbox/Policy；cleanup闭合后才按final pair计算一次public cancelled terminal并返回。cancel或complete response-loss均用same key/exact refs重试。

crash window matrix固定：bind commit前crash→`inspectBinding` missing，已commit authority不存在，same-key resume未提交步骤；bind commit后但return前、return后但markDispatched前→`inspectBinding`取得同一row stored digest/original ref，Effect owner inspector返回prepared exact ref，Session cancel→authority complete，network execute=`0`；markDispatched response loss且commit未发生→Session仍prepared，走同一cancel路径；commit已发生→Session owner返回current dispatched，先bootstrap stored binding、再由Effect owner inspector返回authorized/dispatching exact ref，禁止cancel，走同一binding的dispatch inspect/complete，仍不得因恢复自动execute；markDispatched applied后、execute前crash→row仍bound/known-not-dispatched，normal complete后Session settle terminal，execute=`0`。execute response-loss/restart且row为active/terminal时，Host只按checked-successor公式返回receipt，Model将其与Session owner current dispatched Attempt exact核对；row与receipt都不恢复或替代Session current state。authorize/begin-dispatch的successor exact ref在无crash时只由owner result沿local context传递；有crash时只由Effect row inspector恢复。prepared cancel和normal dispatch永远命中同一Host row；任何分支都不latest lookup、不猜revision、不把new Runtime变成original mutation owner。

inspection transport loss不能由01或Model合成四态/digest/citation；authority complete先保持Effect reconciliation-required并返回reconciliation，retry仍用same exact binding。row不提供list/latest/scan-by-attempt-id API；schema-1 retention无delete/purge、跨restart永久保留，未来GC必须另立Contract。

### 6.2 七个 runtime role、两个schema role、Operation anti-corruption 与控制顺序

| `ModelCallDependenciesV1` role | 029 production mapping | exact owner rule |
|---|---|---|
| `operations` / `ModelCallOperationPort` | `operations` foreign anti-corruption adapter | closed decode `applied/replayed/no_change`；只传播 owner-confirmed refs；不查 latest/repository |
| `toolSchemas` / `M2FrozenToolSchemaResolverPortV1` | `createM2FrozenToolSchemaResolverV1` → accepted ITEM-14 `AdminFreezeService.resolveForUse` | 只从same frozen bundle的live Tool snapshot投影完整input schema；绑定metadata/snapshot/use事实；不读Store、不编译/伪造schema |
| `contractSchemas` / `M2StructuredOutputContractResolverPortV1` | `createM2StructuredOutputContractResolverV1` → composition-injected actual 05-023 `OutputContractSchemaResolverV1` object | exact input→foreign resolve once→closed五键same-ref/Kernel schema/fingerprints；Model Function specifier/get/compiler/schema reader=0 |
| `networkAuthority` / `M2ModelNetworkAuthorityPreparationPortV1` | opaque binding captured authority Port | exact methods=`prepare,inspectBinding,recoverPrepared,complete`；inspectBinding只接stable ref并返回stored digest/original facts，recoverPrepared接stable binding + original/current Effect lineage；complete不接observation，Host只按stable binding取四态、Effect只消费owner-confirmed current ref；Model不mint |
| `modelNetwork` / `ModelCallNetworkPort` | 034 accepted network-preparation factories + opaque binding captured Host Port | source构造Host 21键execute input；current exact `effectRef`供live-check，stable binding二键供row定位；caller永不提供；only `markDispatched(applied)`后execute；不注入第二authority/preparation source |
| `resources` / `ModelCallResultResourcePort` | 030 canonical artifact writer → `resultResources.create` | 只接 validated finished artifact；返回 published exact ref；不持有 Resource Store |
| `adapter` / `ModelCallProviderTransitionPort` | `resolution.prepareUse`返回的validated provider lease adapter | closed捕获`prepare/consume/cancel/finalize/classify`与原receiver；consume/finalize后必须经030 validator；不持久化raw frame |
| `usage` / `ModelCallUsageCommitPort` | 031 terminal source → `usage.commit` | 只在 finished artifact + current refs 后一次 commit；返回 exact ref/digest |
| `structuredOutput` / `ModelCallStructuredOutputPort` | `structuredOutput.finalize` | `none` 只验证 pass-through；其余模式只消费 published Resource ref；invalid 无 typed success |

控制顺序固定：whole caller graph closed projection/fresh freeze（dependency call=`0`）→ Operation prepare → prepareAttempt；每次Operation owner receipt都以唯一projector替换current Operation/Attempt pair，后续命令不得复用historical revision。取得owner-confirmed current pair后先且只调用一次`operations.replayTerminal({schemaVersion:1,operationRef:currentOperationRef})`，成功则按CTR-128 closed decode current pair与terminal evidence并直接返回，Resolution/Schema/Credential/authority/network/Provider/Resource/Usage及Operation mutation均为0；只有该exact read返回accepted `INVALID_TRANSITION`才表示nonterminal并继续。随后对replayed/no-change才按stable ref调用captured `authority.inspectBinding`，再按stored original Effect ref调用owner `inspectCurrent`，prepared再`authority.recoverPrepared` → 无bound才resolution/input → optional `toolSchemas.resolve` + optional `contractSchemas.resolve` → 用schema-bearing DTO组装真实tools/structured Provider request → provider/credential → `authority.prepare`（只提交idempotency key；producer按prepared Effect→Policy allow→Sandbox/Fence→以original Effect计算guard+唯一fingerprint→durable bound→Effect authorize/begin-dispatch）→ Model以returned original Effect/Fence重算并核对fingerprint与完整preparation digests → M2十键network preparation → markDispatched并替换current pair → Host 21-key execute → Provider consume/finalize并取得canonical terminal artifact → `authority.complete`前先再次`authority.inspectBinding`取stored digest、再stable Host inspect + current Effect settle/reconciliation → ResultResource → structured output恰一次 → Usage → Operation terminal并再次消费当时current pair。任一schema resolver未返回owner-valid完整schema时Provider prepare/credential/authority/network=`0`。recoverPrepared命中bound时则Session cancel→authority complete→cancelled terminal，schema resolver/后续prepare/mark/execute=`0`。legacy ModelNetwork preparation inspect不得替代任一authority inspection。只有`markDispatched(applied)`可execute；Effect lifecycle未durable闭合时不得返回Model terminal。

四个durable owner的commit与response-loss规则是控制顺序的一部分：authority completion未知时ResultResource/Structured/Usage/Operation=`0`；ResultResource create未知时只用ITEM-04 same-key replay/inspection恢复resource ref，Structured/Usage/Operation=`0`；Usage commit未知时保留已证明ResultResource/Structured facts，只用03-031 same-key source恢复usage ref/digest，Operation=`0`；Operation settle未知时不回滚或复制前三个owner结果，只以ITEM-04同命令key重放并用唯一Operation projector判断`applied|replayed|no_change`。任何阶段都不得重跑Host execute或Provider finalize来“补证据”。

owner `OperationMutationReceipt`进入Model边界时必须由`model/core/application/call-model.ts#projectM2OperationMutationFactV1`唯一closed decode exact owner字段`disposition,commandKind,commandFingerprint,committedOperationRef,changedAttemptRef?,operation`，再投影为以下Model exact union；Model不向foreign owner新增字段。adapter只调用这个core projector，不得声明本地method-kind、receipt/presence key table或第二projector：

```ts
type M2OperationCommandKindV1 =
  | "prepare-operation"
  | "prepare-attempt"
  | "mark-dispatched"
  | "settle-attempt"
  | "mark-unknown"
  | "cancel-operation";

type M2OperationMutationFactV1 =
  | Readonly<{
      schemaVersion: 1;
      disposition: "applied";
      commandKind: M2OperationCommandKindV1;
      commandFingerprint: `sha256:${string}`;
      currentOperationRef: ExactRef<"operation">;
      currentAttemptRef?: ExactRef<"attempt">;
    }>
  | Readonly<{
      schemaVersion: 1;
      disposition: "replayed";
      commandKind: M2OperationCommandKindV1;
      commandFingerprint: `sha256:${string}`;
      historicalOperationRef: ExactRef<"operation">;
      historicalAttemptRef?: ExactRef<"attempt">;
      currentOperationRef: ExactRef<"operation">;
      verifiedAttemptRef?: ExactRef<"attempt">;
    }>
  | Readonly<{
      schemaVersion: 1;
      disposition: "no_change";
      commandKind: M2OperationCommandKindV1;
      commandFingerprint: `sha256:${string}`;
      currentOperationRef: ExactRef<"operation">;
      verifiedAttemptRef?: ExactRef<"attempt">;
    }>;
```

`prepare`三个Attempt字段一律absent；`prepareAttempt|markDispatched|settleAttempt|markAttemptUnknown|cancel`则`applied.currentAttemptRef`、`replayed.historicalAttemptRef+verifiedAttemptRef`、`no_change.verifiedAttemptRef`分别required，其他Attempt字段exact absent。method→owner kind固定为`prepare→prepare-operation`、`prepareAttempt→prepare-attempt`、`markDispatched→mark-dispatched`、`settleAttempt→settle-attempt`、`markAttemptUnknown→mark-unknown`、`cancel→cancel-operation`。cancel input恰为accepted `{operationRef,attemptRef,terminalFingerprint,reasonCode,idempotencyKey}`，`attemptRef`在本恢复路径required且必须是recoverPrepared输入的current prepared ref；owner projection必须证明current Operation/Attempt均cancelled。其余算法固定：先要求owner `commandKind`等于当前method且`commandFingerprint`为canonical sha256；该fingerprint由ITEM-04 owner计算并原样保留，Model不重算foreign private preimage。随后要求`operation.kind="model_call"`、session/operation id与调用链一致，`operation.attemptRefs`为dense、unique exact refs。`applied`要求`committedOperationRef===operation.ref`，Attempt命令还要求`changedAttemptRef`存在且逐字出现在该current projection；`replayed`把`committedOperationRef/changedAttemptRef`仅投影为historical，再从同一owner `operation.ref/attemptRefs`按本命令的`attemptId`或input Attempt id恰好匹配一次得到current/verified pair；`no_change`要求`committedOperationRef===operation.ref`且`changedAttemptRef`absent，再以同算法验证Attempt。任何missing/extra、ref relation、owner kind/digest grammar drift或零/多匹配都进入reconciliation。该算法不调用`get/list/latest/repository`，不按最大revision选latest。新different Session command只消费`currentOperationRef + currentAttemptRef|verifiedAttemptRef`；receipt union里的historical refs永不用于authority、dispatch、execute或settle。mark前另行冻结的`originalPreparedAttemptRef`不是replayed receipt的historical ref，只进入network request/fingerprint/binding/preparation；mark applied后的Host execute、authority completion与terminal使用live current ref。`markDispatched`为`replayed/no_change`时external execute恒为0并转inspect/reconcile。

terminal `receiptDigest`由Model core唯一拥有，不从Operation、Provider、Host、authority或caller接收；adapter只调用`model/core/application/call-model.ts#computeM2ModelCallTerminalDigestV1`，不得复制tag/FRAME/limits/hash实现。算法固定为`sha256(TAG || FRAME(encodeCanonicalJsonValueV1(preimage).bytes))`，`TAG=UTF8("prologue-m2-model-call-terminal-v1\0")`，FRAME是4-byte unsigned big-endian byte length；encoder limits exact为`{maxDepth:6,maxNodes:4096,maxObjectProperties:8,maxArrayItems:1024,maxStringUtf8Bytes:512,maxCanonicalBytes:262144}`。preimage是dense tuple，字段位置固定：completed=`[1,"completed",operationRef,attemptRef,resultResourceRef,usageReceiptRef]`；failed/cancelled=`[1,kind,operationRef,attemptRef,code,resultResourceRefs,usageReceiptRefs]`；reconciliation=`[1,"reconciliation_required",operationRef,attemptRef,stage,[networkPreparationRef|null,dispatchReceiptRef|null,resultResourceRefs,usageReceiptRefs]]`，absent optional必须编码为`null`。exact-ref arrays逐字使用owner-verified frozen order且禁止duplicate。digest只在所有必需owner结果确定并完成最终terminal投影后、return前计算一次；response loss/restart从同一durable owner facts重建相同preimage，因此same terminal replay必须byte-identical。它只是Model terminal内容完整性/幂等digest，不是Host、Policy、Sandbox、Effect、Fence或network dispatch authority，也不能用于授权execute。

restart recovery只有两条，但共同前缀唯一：source只重建stable `authorityBindingRef`，先调captured `authority.inspectBinding`取得stored digest/original facts，再以stored original ref调10-011 `inspectCurrent`取得current exact Effect；legacy Host preparation inspect不得代替。current Attempt=`unknown|dispatched`时把两组事实交captured authority `complete`，不得再prepare/execute；current Attempt=`prepared`时交`recoverPrepared`。若stable lookup命中bound，严格执行Session cancel→authority complete，且prepare/network/mark/execute=`0`；若owner-confirmed missing，才可用same keys恢复尚未commit的authority preparation。new Runtime在Host durable owner边界始终只发inspection；Host内部active→unknown CAS不把dispatch/settle authority授予caller。任何identity/digest drift或inspection uncertainty进入reconciliation，绝不latest lookup。

### 6.3 foreign code → M2 stable code exact mapping

| owner code | M2 code / terminal |
|---|---|
| factory raw dependency、non-member/plain-copy binding | `MODEL_INPUT_INVALID`；Model/Host call=0 |
| invalidated binding被source creation/new start/in-flight边界观察到 | `RECONCILIATION_REQUIRED`；不透传`RUNTIME_NOT_READY`；后续authority/Host call=0 |
| start decode、timeouts、`MODEL_INPUT_INVALID`、`CREDENTIAL_INVALID`、`OPERATION_INVALID`、`PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`、`PROVIDER_CAPABILITY_INVALID` | `MODEL_INPUT_INVALID` |
| `MODEL_INPUT_RESOURCE_STALE/UNSUPPORTED/UNAVAILABLE` | 同码 |
| `MODEL_OPTION_UNSUPPORTED`、`MODEL_TOOL_DEFINITION_STALE`、`MODEL_TOOL_CHOICE_UNAVAILABLE` | 同码 |
| `MODEL_RESOLUTION_DENIED/AMBIGUOUS`、`MODEL_REF_STALE`、`MODEL_CAPABILITY_MISMATCH` | 同码 |
| 任一 owner `IDEMPOTENCY_CONFLICT`、`MODEL_NETWORK_IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` |
| `CREDENTIAL_NOT_FOUND`、`REAUTH_REQUIRED`、`CREDENTIAL_UNAVAILABLE` | 同码 |
| `ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH` | 同码 |
| authority `deny|ask` | `NETWORK_DENIED`；known-not-dispatched，network prepare/mark/execute=0 |
| authority `unavailable` | `NETWORK_ENFORCEMENT_UNAVAILABLE`；network prepare/mark/execute=0 |
| authority `error`、authority digest/ref/relation malformed | pair前safe error；pair后`reconciliation_required/network_prepare`；network prepare/mark/execute=0 |
| authority `complete.error`、Effect lifecycle/citation/Host-inspect relation malformed | `reconciliation_required/network_execute`；保留Effect/Fence/Sandbox/Policy refs，Resource/Usage/Operation terminal write=0 |
| `MODEL_NETWORK_REVOKED` | `NETWORK_DENIED`；known-not-dispatched failed terminal，execute 不重放 |
| `MODEL_NETWORK_AUTHORITY_INVALID`、`MODEL_NETWORK_UNAVAILABLE`、`MODEL_NETWORK_SEND_CLOSED` | `NETWORK_ENFORCEMENT_UNAVAILABLE`；未证明 not-dispatched 则改为 reconciliation terminal |
| `MODEL_NETWORK_TIMEOUT` | cancelled terminal `MODEL_TIMEOUT`；dispatch fact 不确定时 reconciliation |
| `MODEL_NETWORK_CANCELLED`、`RESOURCE_CANCELLED` | cancelled terminal `MODEL_CANCELLED`；dispatch fact 不确定时 reconciliation |
| Provider failed terminal、`PROVIDER_ARTIFACT_INVALID/TOO_LARGE` | `PROVIDER_ERROR`；malformed relation/digest 则 reconciliation |
| structured-output invalid、`RESOURCE_INVALID/TOO_LARGE/INTEGRITY_FAILED` | `OUTPUT_VALIDATION_FAILED` |
| `USAGE_UNAVAILABLE` | `USAGE_UNAVAILABLE`；已发网时必须保留 evidence，不自动 execute |
| exact `operations.replayTerminal` read返回accepted `INVALID_TRANSITION` | 仅表示当前pair尚未terminal；该错误不向外返回，继续正常ModelCall链 |
| `MODEL_NETWORK_NOT_FOUND/MISMATCH`、`STORAGE_CORRUPT`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`REVISION_CONFLICT`、除上一行exact replay exception外的`INVALID_TRANSITION`、`RETRY_NOT_SAFE`、其余 Resource/Usage/Operation owner code、foreign throw/raw unknown/malformed | `RECONCILIATION_REQUIRED` |

### 6.4 文件范围

revision 27 accumulated candidate仍按以下全量allowlist验收，但revision 28 writer只可修改随后列出的exact correction subset；两者不能混写为“revision 28重做整份candidate”。

revision 28 exact correction subset：

```text
packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts
packages/sdk/test/item-03/model-call-schema-resolution.test.ts                    # 必要时
packages/sdk/test/item-03/model-core-boundary.test.ts                              # 必须补topology/AST gate
packages/sdk/test/fixtures/item-03/model-call-schema-resolution.v1.json            # 仅现有owner mutation不足时
```

除此以外revision 27其余candidate文件不得因本修订产生新diff。accumulated candidate允许范围：

```text
packages/sdk/src/model/core/ports/model-call.ts
packages/sdk/src/model/core/application/call-model.ts
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/adapters/m2-model-call-source.ts
packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts
packages/sdk/src/model/adapters/tauri-model-network.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
packages/sdk/test/item-03/model-call-production.test.ts
packages/sdk/test/item-03/model-call-schema-resolution.test.ts
packages/sdk/test/fixtures/item-03/model-call-schema-resolution.v1.json
packages/sdk/test/item-03/model-call-operation-ref.test.ts
packages/sdk/test/item-03/model-network-host-port.test.ts
packages/sdk/test/item-03/model-network-host.test.ts
packages/sdk/test/item-03/model-network-ambiguous.test.ts
packages/sdk/test/fixtures/item-03/model-network-ambiguous.v1.json
packages/sdk/test/item-03/model-network-send-closed.test.ts
packages/sdk/test/fixtures/item-03/model-network-send-closed.v1.json
packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts
packages/sdk/test/fixtures/item-03/model-network-dispatch-inspection.v1.json
packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts
packages/sdk/test/fixtures/item-03/model-call-prepared-authority-recovery.v1.json
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/src/model_network_dispatch.rs
crates/prologue-storage/tests/model_network_dispatch_claim.rs
crates/prologue-storage/tests/model_network_dispatch_promote.rs
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
docs/items/ITEM-03-model-credential-usage/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-029.md
```

revision 28明确禁止修改`src/composition/**`、Model core/Port/source、Host/Rust、package exports/API Report baseline、ITEM-04/05 owner文件、Function/Agent；05-023 accepted files必须diff=0。existing `model_network_inspect_v1` command/capability/ACL、24列row与revision 27其余candidate逐字保持。若实现发现exact correction subset不足，立即停止并回到Contract review，不能静默扩大。

## 7. 验收

### 7.1 验收案例

- 正向：OpenAI/Anthropic 各一条 production transition 经过同一 source，分别携带真实frozen tools与非`none` structured mode，返回 exact completed refs/digest；验证whole-input first-call preflight、七runtime role+两个schema role mapping与`Provider finalize→authority complete→ResultResource→structured→Usage→Operation` full order。真实Session owner证明prepared Attempt rev1进入request/fingerprint/binding/preparation，mark applied返回dispatched rev2进入Host execute/dispatch receipt/后继terminal；Host只核对same id + direct successor，不回写stable row，live execute与active/terminal durable inspection都byte-exact返回`mndisp:<id>@rev2`。Tool definitions逐项来自accepted ITEM-14 live frozen-use snapshot的完整`inputSchema`；Structured request通过actual 05-023 resolver+actual Contract Admin service取得closed五键结果，Model foreign resolve=1且Provider adapter实际收到非none schema-bearing request。Structured `none`时foreign resolve=0。
- 负向：canonical invalid、binding/authority deny/error等均无typed success；Provider failed/cancelled/stream-loss在Host execute后也必须先authority complete，不能绕过Effect settle/reconciliation；factory/start getter/Proxy/extra/symbol不执行。
- 边界：caller `operationRef`、caller/fixture-supplied `CompiledJsonSchemaV1` 与任何caller-supplied Host execute input均被拒；whole-input preflight逐字拒绝`seed=-0`、含`/`的Operation/Attempt id、UTF-8 250-byte Attempt id、0/1025 messages、stop单项/合计UTF-8超限、正文/数组超限及nested accessor/symbol/Proxy/cycle，且全部dependency call=0；249-byte Attempt id必须成功并使`mndisp:`结果恰为256-byte合法ExactRef。Tool resolver逐项核对bundle/session/ref/name/description/input+output fingerprint/snapshot/use digest。Contract consumer factory exact key=`outputContractSchemas`并captured foreign `resolve`+original receiver；actual 05-023 resolver+actual Contract Admin service分别创建active output/input Contract，output成功closed五键same-ref/Kernel schema/schema+definition fingerprints，input-direction foreign resolve=1且source投影为`reconciliation_required/input`，Provider prepare/credential/authority/network=`0`。success missing/extra/symbol/accessor/inherited/Proxy、wrong ref/schema/fingerprint与malformed error三元组均fail closed；accepted stale三元组唯一映射`MODEL_INPUT_RESOURCE_STALE`，其他accepted/unknown throw映射relation mismatch且raw marker/cause不泄漏。AST必须证明Model Function所有specifier=0、get/compiler/schema reader=0、full production SCC=0且scanner exemption=0。authority prepare input的dispatch exact一键、authorized result exact十二键；producer与Model分别用accepted owner函数从original prepared Effect/Fence计算同一guard/fingerprint，任一值、ref、stored digest或revision漂移都在network prepare前closed且不得出现第二digest。current Effect revision改变时guard、preparation receipt、dispatch fingerprint、authorityDigest、authority binding digest五项逐字不变；Effect id/state/Fence drift仍closed。`model_network_prepare_v1` legacy exact七键与M2 exact十键各有success，八/九/十一键及mixed/extra拒绝，M2必须用UTF-8 ID `<=249` bytes且revision`<=2_147_483_646`的original prepared Attempt，250-byte ID与max revision都在bind前拒绝；foreign runtime/missing/corrupt/non-bound/digest/Attempt/fingerprint drift在process-local preparation mint前closed。内部old 19-key execute DTO拒绝、新21-key exact DTO接受；execute Attempt必须是same-id `original+1` owner-returned current ref，same revision、`+2`、different id、overflow均在外网写前拒绝。active/terminal inspection receipt只能按Host checked-successor公式投影，Model再与Session owner current Attempt exact核对；current exact `effectRef`仅供live-check、stable binding二键仅供row lookup；`inspectBinding/recoverPrepared/complete`与ResultResource/Usage success均以expected context exact decode，completion current Attempt与stored original只比kind+id并由Session owner state证明；`inspectBinding`只凭stable ref返回stored digest/original facts并覆盖七phase，foreign/missing/corrupt/response-loss closed；四态只能来自SQLite row，composition/Mock/citation/dispatch ref自证均被literal拒绝；Model自行mint ref=`0`；Operation三variant只由core projector投影且不查latest；stale/foreign owner/digest mismatch/malformed Host response fail closed。
- 恢复：authority prepare只在durable bound后authorize并以Effect `dispatching` ready；bound response-loss/current prepared必须用stable `authorityBindingRef`命中同一row，并由Effect lineage inspector取得current exact ref后Session cancel→authority complete，zero execute；Host execute/response-loss后必须authority complete，known→Effect settle、active/unknown→require-reconciliation。active/terminal restart inspection从Host checked-successor公式取得receipt后，必须与Session owner current Attempt逐字段exact相等；Model不从stored original推算revision。current Attempt或Effect revision变化都不改变Host lookup binding或stable fingerprint；authorize/begin/inspect/settle/reconcile各窗口只用原binding + owner-confirmed exact ref，不查latest、不猜revision、不撤销authorized Effect、不重放execute。Structured Output finalize throw/reject只进入`reconciliation_required/structured_output`并保留Resource evidence，恰调用一次且Usage/Operation=0。
- 并发：same key replay；different digest conflict；duplicate dispatch最多一次外部 execute。
- provenance：Model私有WeakSet只证明binding factory来源；plain copy/structured clone/type cast不是member且call=`0`，post-factory替换raw dependency不影响captured receiver。production同attachment关系由01-026 trusted construction root、零public Port/identity injection by construction验收，不用shape identity宣称Host provenance。invalidated binding统一Model `RECONCILIATION_REQUIRED`；Runtime gate才可以在进Model前返`RUNTIME_NOT_READY`。
- digest：四terminal literal preimage/tag/FRAME/字段顺序、same terminal replay、settle/response-loss/restart重建全部byte-identical；改变kind/code/ref/array顺序/stage会改变digest；adapter没有第二terminal digest实现且该digest不能通过Host authority assertion。durable binding在七phase读取/重放/CAS前均由stored immutable facts重算，tamper stored digest或任一preimage列一律closed。
- owner response-loss：authority、ResultResource、Usage、Operation四个owner逐一注入commit-before-loss与commit-after-loss；只准same-key replay/inspection推进，后继call count与evidence refs符合§6.2，Host execute/Provider finalize不重复。foreign Structured Output finalize没有inspection Contract，throw/reject不得catch后重试。
- Rust SQLite / Host durability：`model-network-dispatch-inspection.v1.json`由storage/Host integration tests直接驱动；fresh create、legacy六列open migration、current二十四列open都在单transaction得到同一24列/PK/one index；unknown/half schema失败且rollback。runner真实close旧file-backed SQLite/Host、reopen同一DB、创建new Host epoch并证明same durable row与`active@4→unknown@5`，另分别证明active/terminal receipt在close/reopen后由stored original rev1投影rev2、original rev`2_147_483_646`投影max、max original在bind前拒绝及corrupt retained overflow row fail closed；不能证明TS source recovery。
- TypeScript source recovery parity：`model-call-prepared-authority-recovery.v1.json`包含录制的Host-owner binding/dispatch snapshots与Effect owner snapshots，不包含SQLite path/row或伪Host写权。runner丢弃旧source/binding，创建new Runtime identity/new opaque binding，以closed adapter replay证明bootstrap→lineage→recover/complete、Session cancel与zero execute；execute response-loss/restart必须从Session owner取得current Attempt并与Host receipt exact核对，receipt drift进入reconciliation。它不能宣称Host durability，也不能从stored original自行加一。两条lane都不能以case-name分派，也不得合写为单一end-to-end结论。

Revision 27行为验收门继续逐字适用：四种settlement-intent各有固定literal digest vector；任一ref/code/array顺序/Usage digest/binding digest变化都改变结果，且所有vector与public terminal digest显式不同。static gate证明public terminal helper不在settle/cancel command构造路径，authority-bound cancel也只消费settlement-intent helper/preimage。completed/failed/cancelled各以actual ITEM-04 service验证loss-before-commit、commit-before-loss、same-command retry与fresh-service `replayTerminal`，final pair/evidence/public digest与无故障路径byte-equivalent；completed replay必须literal拒绝zero/multiple Result或Usage pair及`terminalResultRef` relation drift。failed/cancelled必须有“两枚不同Usage refs + 同一canonical digest”正例并被真实owner接受；重复exact Usage ref、重复ResultResource ref及ref/digest长度不等必须拒绝。terminal replay后Resolution/Schema/Credential/authority/network/Provider/Resource/Usage/Operation mutation全部为0；exact replay `INVALID_TRANSITION`继续正常链，其他Operation transition error稳定reconciliation；zero-attempt或foreign terminal evidence稳定reconciliation。Revision 28只新增zero-Function-specifier/schema consumer/topology验收，不重新授权其余candidate行为。

TS bind/mark四窗口必须逐row实际触发，restart都创建new opaque binding；Rust `cases[]`每row至少消费一次，删改setup/action必须使真实行为断言失败。direct predecessor `WO-ITEM-05-023`已accepted且checkpoint=`cf1c73f1`；current revision 28首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`，现`ready/done/accepted`。

### 7.2 literal 验证命令

实现者必须逐字运行：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-schema-resolution.test.ts packages/sdk/test/item-03/model-call-operation-ref.test.ts packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts packages/sdk/test/item-03/model-call-dispatch.test.ts packages/sdk/test/item-03/model-network-host-port.test.ts packages/sdk/test/item-03/model-network-host.test.ts packages/sdk/test/item-03/model-network-ambiguous.test.ts packages/sdk/test/item-03/model-network-send-closed.test.ts packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts packages/sdk/test/item-03/model-core-boundary.test.ts packages/sdk/test/item-03/provider-artifact.test.ts packages/sdk/test/item-03/provider-usage-terminal.test.ts packages/sdk/test/item-04/result-resource-production-composition.test.ts packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/rf-gate-topology.test.ts --maxWorkers=1 --fileParallelism=false
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test model_network_dispatch_claim --test model_network_dispatch_promote -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_03_model_network --test plugin_contract -- --test-threads=1
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/model/core/ports/model-call.ts packages/sdk/src/model/core/application/call-model.ts packages/sdk/src/model/core/index.ts packages/sdk/src/model/adapters/m2-model-call-source.ts packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts packages/sdk/src/model/adapters/tauri-model-network.ts packages/sdk/test/item-03/model-core-boundary.test.ts packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-schema-resolution.test.ts packages/sdk/test/fixtures/item-03/model-call-schema-resolution.v1.json packages/sdk/test/item-03/model-call-operation-ref.test.ts packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts packages/sdk/test/item-03/model-network-host-port.test.ts packages/sdk/test/item-03/model-network-host.test.ts packages/sdk/test/item-03/model-network-ambiguous.test.ts packages/sdk/test/fixtures/item-03/model-network-ambiguous.v1.json packages/sdk/test/item-03/model-network-send-closed.test.ts packages/sdk/test/fixtures/item-03/model-network-send-closed.v1.json packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts packages/sdk/test/fixtures/item-03/model-call-prepared-authority-recovery.v1.json packages/sdk/test/fixtures/item-03/model-network-dispatch-inspection.v1.json crates/prologue-storage/src/sqlite.rs crates/prologue-storage/src/model_network_dispatch.rs crates/prologue-storage/tests/model_network_dispatch_claim.rs crates/prologue-storage/tests/model_network_dispatch_promote.rs crates/prologue-host-tauri/src/model_network.rs crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/item_03_model_network.rs crates/prologue-host-tauri/tests/plugin_contract.rs docs/items/ITEM-03-model-credential-usage/README.md docs/items/ITEM-03-model-credential-usage/plan.md docs/items/ITEM-03-model-credential-usage/contract.md docs/items/ITEM-03-model-credential-usage/behavior.md docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-029.md
rg -n 'M2FrozenToolSchemaResolverPortV1|M2StructuredOutputContractResolverPortV1|createM2FrozenToolSchemaResolverV1|createM2StructuredOutputContractResolverV1|M2ModelNetworkAuthorityPreparationPortV1|M2ModelNetworkAuthorityBindingInspectionInputV1|M2ModelNetworkAuthorityBindingInspectionResultV1|M2ModelNetworkAuthorityPreparedRecoveryInputV1|M2ModelNetworkAuthorityCompletionInputV1|prepare|inspectBinding|recoverPrepared|complete|M2AcceptedModelRuntimeBindingV1|createM2AcceptedModelRuntimeBindingV1|WeakSet|WeakMap|ModelNetworkHostPort' packages/sdk/src/model/core/ports/model-call.ts packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts packages/sdk/src/model/adapters/m2-model-call-source.ts
if rg -n 'PrologueHost|getBridge\(|from .*host/contract|from .*host/tauri' packages/sdk/src/model/adapters/m2-model-call-source.ts; then exit 1; fi
if git diff --name-only -- packages/sdk/src/host/manifest.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/src/host/tauri/bridge.ts crates/prologue-host-contract crates/prologue-host-tauri/build.rs crates/prologue-host-tauri/permissions | rg .; then exit 1; fi
if rg -n 'model/|ModelNetwork' packages/sdk/src/host/contract.ts; then exit 1; fi
if rg -n 'function (projectM2OperationMutationFactV1|computeM2ModelCallSettlementIntentFingerprintV1|computeM2ModelCallTerminalDigestV1)|const (OPERATION_METHOD_KIND|M2_SETTLEMENT_INTENT_TAG|M2_TERMINAL_TAG)' packages/sdk/src/model/adapters/m2-model-call-source.ts; then exit 1; fi
rg -n 'projectM2OperationMutationFactV1|computeM2ModelCallSettlementIntentFingerprintV1|computeM2ModelCallTerminalDigestV1|replayTerminal' packages/sdk/src/model/core/application/call-model.ts packages/sdk/src/model/core/ports/model-call.ts packages/sdk/src/model/core/index.ts packages/sdk/src/model/adapters/m2-model-call-source.ts
if rg -n 'from "\.\./core/(application|ports|domain)/' packages/sdk/src/model/adapters/m2-model-call-source.ts packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts; then exit 1; fi
if rg -n 'function/core|ContractAdminServiceV1|compileContractDefinitionV1|\bcontracts\b|snapshot\.definition|limitsFingerprint|definitionValues' packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts; then exit 1; fi
rg -n 'outputContractSchemas|Reflect\.apply|validateCompiledJsonSchemaOutputV1|M2_SCHEMA_OWNER_RELATION_MISMATCH|MODEL_INPUT_RESOURCE_STALE' packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts packages/sdk/test/item-03/model-call-schema-resolution.test.ts packages/sdk/test/item-03/model-core-boundary.test.ts
```

canonical `rf-gate-topology.test.ts`在revision 28实现前只允许Function↔Model SCC这一项预期失败；revision 28验收必须`5/5`全绿，不得修改该gate文件或增加scanner exemption。

`model-call-schema-resolution.test.ts`与`model-call-schema-resolution.v1.json`必须literal证明：Tool path接线actual `createToolFreezeService`的accepted `resolveForUse`，从owner `CanonicalToolManifestV1`取得完整input schema，逐项匹配bundle/session/ref/name/description/input+output fingerprint/snapshot/use digest；session-scoped bundle成功，而operation-scoped owner receipt因029没有operation scope input而closed拒绝，绝不拿current Operation ref猜scope。Contract path必须actual构造`createContractAdminServiceV1`与05-023 `createOutputContractSchemaResolverV1`，再把actual resolver作为unknown object以factory exact key`outputContractSchemas`注入Model；不得从Function import任何type/value到Model production。active output case foreign resolve恰一次并返回closed五键same-ref/Kernel-validated compiled schema/schema+definition fingerprints；active input case foreign resolve仍恰一次但稳定relation mismatch，Provider prepare/credential/authority/network=0；structured `none`时foreign resolve=0。accepted stale exact三元组唯一映射`MODEL_INPUT_RESOURCE_STALE`，resolver/input/relation accepted三元组与unknown/malformed/hostile throw映射`M2_SCHEMA_OWNER_RELATION_MISMATCH`且raw marker/cause不泄漏。fixture只给source input与owner mutations，不直接返回expected schema；getter/Proxy/extra/symbol/malformed success/fingerprint drift均Provider prepare=0。source AST必须证明Model Function所有specifier、Contract get/compiler/definition/limits/schema reader、第二compiler/canonicalizer与fingerprint→schema lookup table均为0。

`model-call-production.test.ts` 必须literal断言whole caller graph在首个dependency call前closed projection，并逐项覆盖`seed=-0`、slash id、250-byte Attempt ID、0/1025 messages、stop/text/array UTF-8上限与nested hostile values的dependency call=0；249-byte Attempt ID必须成功进入owner链并生成256-byte合法`mndisp:` receipt ID，字节计数不得使用UTF-16 code unit。factory exact捕获`toolSchemas.resolve/contractSchemas.resolve`且`runtimeBinding` exact type为`M2AcceptedModelRuntimeBindingV1`。合法tools/structured经owner-backed schema resolvers形成真实non-empty/non-none Provider request与structured finalize，禁止empty/none占位。authority `prepare/inspectBinding/recoverPrepared/complete` exact methods/input/result：prepare dispatch exact一键、authorized exact十二键；authority与Model分别用original prepared Effect + returned Fence调用accepted guard/dispatch owners，唯一`dispatchFingerprint`逐字进入durable binding、mark、Host prepare/execute/complete，current Effect只进入execute live-check且不改变五项stable digest；complete无observation，binding捕获四authority methods与`effectLineage.inspectCurrent`。Operation真实owner projection至少推进revision `1→2→3`，明确保留prepared Attempt作为stable authority ref、把mark returned dispatched direct successor交Host execute/receipt和后继terminal；same-revision、`+2`、ID drift及replayed/no_change execute均拒绝。顺序逐字为Provider finalize→authority inspect/lineage/complete→ResultResource→structured恰一次→Usage→Operation；Structured throw/reject进入reconciliation且不得second call。四owner各有commit-before/after-response-loss call-count/evidence/settle矩阵。测试还要断言adapter只import core owner helpers、没有preliminary/第二digest/projector/terminal副本；Effect optional presence只来自accepted ITEM-10 owner result。

prepared-recovery fixture/test是TypeScript source/adapter parity lane：fixture必须携带closed binding/dispatch/Effect snapshots和实际schedule，table-drive bind commit before/after return、markDispatched commit/response四窗口、prepared bound cancel、active/terminal/unknown completion与owner relation drift；每案覆盖restart、Session cancel exact fingerprint/key/receipt与network execute=`0`。execute response-loss/restart的active/terminal case必须从Session owner取得current Attempt，并要求Host inspection `dispatchReceiptRef.id==="mndisp:"+currentAttempt.id`且revision exact等于current Attempt；drift进入reconciliation。逐字拒绝caller digest bootstrap、list/latest、Model revision arithmetic、Host row current-ref自证和第二row/key。runner必须真正释放旧source/binding并创建new Runtime identity/new opaque binding，以closed recorded owner snapshots驱动相同production source；不得只检查字符串列表、复用单一harness、打开SQLite、宣称Host epoch durability或按fixture `caseId`/字符串名单直接返回expected。

dispatch-inspection fixture与Rust storage/Host tests是durability lane：必须直接驱动真实file-backed SQLite row，逐字证明fresh/open/migration单transaction exact schema、single authority binding digest重算、24列/one partial index、`inspectBinding`七phase/十三键及逐phasepresence invariant、foreign-corrupt-loss闭集、同一row贯穿prepared与normal dispatch、CAS、bound/claimed/ambiguous/active、new epoch owner-internal active→unknown、并发/response-loss/真实Host+SQLite close/reopen restart、terminal、missing不是known-not-dispatched、stored receipt digest、current Attempt/Effect revision变化仍由stable binding命中original row、inspection response-loss不合成事实、retention。active/terminal close/reopen必须按stored original checked-successor投影同一receipt，覆盖249-byte ID成功、250-byte bind前拒绝且row absent、corrupt retained 250-byte row fail closed、rev1→2、rev`2_147_483_646`→max、max original bind拒绝与corrupt overflow row fail closed；不加column、不回写row。`model_network_prepare_v1`必须有legacy七键与M2十键success，并拒绝八/九/十一键、foreign Runtime/missing/corrupt/non-bound/digest/Attempt/fingerprint drift，所有拒绝都发生在process-local preparation mint前；existing preparation inspect逐字零漂移。该lane不创建Model source/binding，也不声称证明TS恢复控制顺序。

21-key regression oracle必须逐字覆盖全部existing success consumers：`model-network-host-port.test.ts`的三条success input、`model-network-host.test.ts`的两条success input、`model-network-ambiguous.test.ts`及其fixture、`model-network-send-closed.test.ts`均升级为exact 21 keys；`model-network-host-port.test.ts`另保留独立exact old19 negative，old19不得被任何success path复用。JS/Rust literal还必须证明21-key order、old19拒绝、missing/extra binding拒绝、stored relation drift拒绝、current successor Effect same-id + live Fence接受、different-id拒绝、Attempt 249-byte success/250-byte pre-bind reject、checked-successor/overflow门、active/terminal receipt与live execute byte identity及command/capability/ACL/bridge counts零漂移；Mock结果不得计作Host durability。accepted Effect prepare→Policy allow→Sandbox→planned Fence→durable bind→authorize→begin-dispatch、successor exact ref local传递或restart owner projection、durable Host inspect→citation builder→settle/reconciliation、prepared-bound cleanup与crash-window same-key/exact-ref matrix、Host live-check只由01-026 `m2-runtime-composition.test.ts` literal证明；029不得用shape-valid refs冒充证据。Operation receipt三态含cancel/zero-latest矩阵由`model-call-operation-ref.test.ts`逐字证明。

Definition of Done：上述命令全绿；revision 28实际实现diff只命中exact correction subset，revision 27其余27-file candidate与05-023 accepted files零新增diff；`model-core-boundary.test.ts`以AST/module resolution证明Model production对Function的static value/type/export-from/`importType`/dynamic/`require` specifier全为0、Model Contract get/compiler/schema reader为0、全production multi-node SCC=0且scanner exemption=0，并保留新增Model core declarations经index exact named投影与两个M2 adapter无core子层deep import；schema focused test以actual 05-023 resolver+actual Contract Admin service证明resolve call count、closed五键、safe error map、input-direction/structured-none零下游。accepted结果为focused schema+boundary=`93/93`、canonical topology=`5/5`、ITEM-03=`71 files / 1018 tests`；Cargo沿用candidate storage=`6/6`与Host=`48/48`；strict/architecture/write-owner/API/docs/diff全绿；Model production Function specifier=`0`、05-023 diff=`0`；fresh A级implementation correction review=`ACCEPT 0/0/0`。不改变public/Port/API/state machine/`PrologueHost`；01-026前public/composition与clean-installed capability仍unavailable，01-026唯一拥有激活。

## 8. 失败与恢复

失败、不确定、response-loss与crash recovery继续逐字服从CTR-ITEM-03-092、本页§6的错误映射与crash-window matrix；任何无法以stable binding、owner-confirmed current Effect lineage与canonical Operation receipt证明的结果均进入`reconciliation_required`，不自动重放外部execute。

## 9. 开工顺序

### 9.1 停止与解锁

revision 15 implementation fresh review为`REJECT 0/8/0`，revision 16/17 fresh Contract review为`REJECT 0/3/0`与`REJECT 0/1/0`；revision 18/19依次关闭产品Contract与module-core topology，revision 19 implementation fresh review仍为`REJECT 0/6/1`。revision 20/21/22 fresh Contract review依次为`REJECT 0/2/0`、`REJECT 0/1/1`与`REJECT 0/1/0`；revision 23 fresh Contract review=`ACCEPT 0/0/0`并完成candidate，但fresh implementation review仍=`REJECT 0/2/0`：pre/post-settle digest语义未分离，双lane fixture没有真实驱动声明窗口。revision 24/25/26 fresh Contract review依次为`REJECT 0/3/1`、`REJECT 0/1/1`与`REJECT 0/1/1`；revision 27 fresh Contract review=`ACCEPT 0/0/0`后仍由全局topology发现Function↔Model SCC。direct predecessor `WO-ITEM-05-023`已`done/accepted`并形成checkpoint `cf1c73f1`；current revision 28只实现其zero-import consumer seam，首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`，页首已为`ready/done/accepted`。revision 28只改schema adapter与必要schema/boundary test/fixture，revision 27其余27-file candidate不变；accepted已关闭`WO-ITEM-05-021` direct predecessor。production authority/lifecycle orchestration、actual Function resolver construction/object injection、trusted construction root与global activation仍由`WO-ITEM-01-026`完成，029不改composition；public/composition仍unavailable。durable four-state/authority-binding producer只归029，Effect current-lineage producer只归10-011，terminal read projection只归ITEM-04。
