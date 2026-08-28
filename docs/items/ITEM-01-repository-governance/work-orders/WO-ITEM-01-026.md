# WO-ITEM-01-026 M2 public composition、authority / Host truth producers、package 与真实消费者

> M2 唯一 integration writer。revision 7 关闭 Contract review-3 B1：Function catalog 仍是 ITEM-05-consented `packages/sdk/src/function/adapters/product-function-admin-repository.ts`（Admin ledger 与 Contract adapter 同构），但必须同时拿到 ITEM-06 graph 与 atomic-store delegate 许可。`FX-ITEM-06-006` 增加 `kind: product-function` / ITEM-05 / 该 writeOwner；`architecture.md` `atomic-store-primitive.delegationBoundaries` 只追加这一条 exact 路径（与 `contract-admin-repository.ts` 并列）。不把 `m2-runtime.ts` 写入任何 mutation family。Session 洞仍按 revision 6：装配只发生在已有 delegate `item04-result-resource-application.ts`。revision 5 persist barrel、revision 4 Elsewhere freeze 与 revision 3 authority 规则不变。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-026` / `CTR-ITEM-01-040` |
| 设计修订 | `7` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/6` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `可发布前的内部完整 consumer_proven 纵切` |
| 已关闭前置 | `WO-ITEM-01-025`、`WO-ITEM-10-011`、`WO-ITEM-03-029`、`WO-ITEM-04-031`、`WO-ITEM-05-021` (`9520c487`)、`WO-ITEM-27-013` 均 `done/accepted` |
| 前置 | `WO-ITEM-01-025`、`WO-ITEM-10-011`、`WO-ITEM-03-029`、`WO-ITEM-04-031`、`WO-ITEM-05-021`、`WO-ITEM-27-013` accepted |
| 后继 | `WO-ITEM-24-015`；M3 实现 |
| 迁移分类 | `全新组装` |

## 1. 功能与目标

让 clean App 从 tarball 安装 `@prologue/sdk`，只经 public API 创建 Runtime，并获得真实 Session、Model、Function 与 AppData facade；完成一次 typed Function/Model 调用与产品记录CRUD/query、持久化结果并在新进程按 exact refs 恢复。把 registry、capability truth、facade binding、API Report 与包产物同步到同一真实状态。GOAL M2 真实消费者冻结为 Elsewhere；in-tree `examples/finite-ai-workflow/**` 只是本 WO 创建的 smoke，不能代替 Elsewhere 最小调用文件。

非目标：不实现任何模块业务、不加入 Agent/Tool，不 publish npm、不把 synthetic registry 或 Mock Host 当生产证据；不把 `examples/clean-consumer` 或 finite-ai-workflow 当成 GOAL 真实消费者。

## 2. 必要背景与系统边界

ITEM-02 已交付 handshake-first Runtime lifecycle 与 Tauri/Memory Host contracts；四个模块 source 由前置 WOs 提供且均已 `done/accepted`。本 WO 是唯一共享写 owner，负责把它们接入 current module registry、composition plan、Runtime façade 与 package subpaths，并迁移已冻结的 Elsewhere 真实消费者最小调用文件（§4.5 / §6）。FlyLeaf 不是本 WO 的冻结消费者。

Model source不签发network authority。`WO-ITEM-03-029`声明并消费Model-owned `M2ModelNetworkAuthorityPreparationPortV1`与opaque `M2AcceptedModelRuntimeBindingV1`，同时交付现有Tauri/SQLite Model network dispatch的durable inspection producer；`WO-ITEM-10-011`另交付Effect owner current-lineage Port。本WO作为trusted production construction root，在同一个validated ready attachment局部scope内创建唯一authority orchestration Port、固定构造029 durable-inspection adapter与10-011 owner Port，并把本地identity/authority/lineage/`ModelNetworkHostPort`封入binding。public caller没有Port/identity/binding/inspection注入入口。01不得import Effect codec/decoder或直读raw Store row；producer不得等待M3、接收caller refs/observation、向`PrologueHost`加字段，或以Mock/citation/dispatch ref/shape-valid ref替代owners。

Session source也不读取raw Host或握手对象。`WO-ITEM-04-031`只声明并消费`M2SessionHostCapabilityTruthPortV1`；本WO必须从同一次validated ready handshake创建唯一safe truth producer，只保留manifest/negotiated digest与sorted capability versions，并把它与同一Runtime lifecycle一起注入Session recovery。它不得复制raw handshake、command IDs、Host identity/platform/attestation或caller mutable object。

## 3. 架构位置与调用链

```text
public createRuntime(M2 options)
→ ITEM-02 preflight/handshake/truth/lifecycle
→ validated ready attachment-scoped trusted construction root
→ create Model authority orchestration（exact `prepare/inspectBinding/recoverPrepared/complete`；Effect prepare → PolicyReceipt → deny/ask terminal；allow时Sandbox → planned-revision Fence → durable bind → authorize → begin-dispatch；recovery/complete先authority inspect、再10-011 lineage）
→ Model-owned opaque binding（authority + Effect owner lineage + ModelNetworkHostPort）
→ create Session safe Host capability truth producer
→ attach Session → Model → Function + AppData module sources
→ publish runtime.session/runtime.model/runtime.functions/runtime.appData
→ consumer call/restart/recover
```

启动在所有 attachments 成功后原子 publish ready facade；失败按逆序 detach。`projectModule` 对四模块返回 `ready, facadeBound:true`；未启用模块仍 disabled/unavailable。

## 4. 技术逻辑

current registry 只把四份 accepted source 标 implemented，并用 owner-provided implementation fingerprint/Host requests/dependencies 构建 snapshot。public input 是 closed M2 preset/options，不接受 caller 注入 adapters、registry、facade、fingerprint、authority refs或feature Port。Runtime facade 捕获同一 verified identity/Host/operation gate；shutdown 后业务方法稳定 `RUNTIME_NOT_READY`。clean consumer 必须离线安装 tarball、独立 Node 进程恢复；Tauri/Provider 条件缺失需明确为未运行，不得替换成 Mock 声称通过。

### 4.1 Model authority production factory

唯一producer path固定为`packages/sdk/src/composition/m2-runtime.ts#createM2ModelNetworkAuthorityPreparationPortV1`。factory dependencies是exact plain own-data object：

```ts
type M2ModelNetworkAuthorityProducerDependenciesV1 = Readonly<{
  schemaVersion: 1;
  runtimeIdentity: RuntimeIdentity;
  verifiedHostIdentity: VerifiedHostIdentity;
  policyReceipts: Readonly<{
    issue(input: unknown): Promise<PolicyReceiptSnapshotV1>;
    inspect(input: unknown): Promise<PolicyReceiptSnapshotV1>;
    revoke(input: unknown): Promise<PolicyReceiptSnapshotV1>;
  }>;
  sandbox: Pick<HostSandboxPort, "capabilities" | "apply" | "assert" | "revoke">;
  effects: Readonly<{
    store: AtomicStorePort;
    runtimeOwner: OwnerScope;
  }>;
  dispatchFences: Pick<DispatchFencePort, "issue" | "inspect" | "revoke">;
  dispatchAuthority: M2ModelNetworkDurableDispatchAuthorityPortV1;
  effectLineage: EffectCurrentLineagePortV1;
  context: Readonly<{
    approvalPolicy: ApprovalPolicy;
    rules: readonly PermissionRuleSnapshot[];
    permissionSnapshotRef: ExactRef<"permission-snapshot">;
    sandboxRootRef: ExactRef<"authorized-root">;
    sandboxMode: SandboxModeV1;
    hostCapabilityDigest: `sha256:${string}`;
    ttlMs: number;
    implementationRef: ExactRef<"data-source-driver">;
  }>;
}>;
```

nested method objects与`context`同样closed；factory构造时捕获method+original receiver，运行中不重读。Policy/Sandbox/Effect/Fence dependencies沿用accepted owners。`dispatchAuthority`只能由同一attachment内固定调用029 `createTauriModelNetworkDurableDispatchAuthorityPortV1`构造，exact methods=`bindPrepared,inspectBinding,inspect`并只运输existing `model_network_inspect_v1` closed branches；authority producer exact methods=`prepare,inspectBinding,recoverPrepared,complete`，其中authority `inspectBinding`只委托captured durable adapter `inspectBinding`。`effectLineage`只能由10-011 `createEffectCurrentLineagePortV1({store,runtimeOwner})`构造，exact method=`inspectCurrent`，composition不接触其Store read/codec/decoder。01-026不接受generic callback/native/status supplier，不复写Effect状态机、authority binding、Host四态/digest、clock或ledger；prepared/normal/restart recovery均先调用captured authority `inspectBinding`取得stored digest/original facts，再调用10-011投影current Effect；legacy `ModelNetworkHostPort.inspect(preparationRef)`不得代替该seam，new Runtime recovery只调用inspection methods。

Port `prepare`严格消费CTR-ITEM-03-092的exact current Attempt + canonical target/request/dispatch input，`dispatch` exact为`idempotencyKey,dispatchFingerprint`，先要求`request.hostCapabilityDigest===context.hostCapabilityDigest`。顺序固定：closed decode/Attempt relation → accepted Policy `fingerprintPolicyTarget`（只计算canonical target fingerprint，不作decision）→ `persistPreparedEffectV1` → `policyReceipts.issue`（内部evaluator恰一次）。令`effectPrepareHex`为`sha256(UTF8("prologue-m2-model-authority-key-v1\0") || FRAME(UTF8(dispatch.idempotencyKey)) || FRAME(UTF8("effect-prepare")))`去掉`sha256:`后的64位lower hex；producer创建的初始ref exact=`{kind:"effect",id:"m2effect."+effectPrepareHex,revision:1}`，并先经Kernel exact-ref decoder验证。该ref只由01 producer确定性分配，Model/caller均不创建或提交；same key得到same ref，different payload复用same key由Effect owner record comparison返回conflict。Effect prepare root exact=`store:<captured>,runtimeOwner:<captured>,prepare,effectRef,idempotencyKey`；raw `prepare` required keys exact=`schemaVersion,sessionRef,operationRef,capability,implementationRef,effectClass,canonicalInput,permissionSnapshotRef,idempotencyKey`，本路径不传optional `expiresAt`，其中`capability={kind:"network",operation:"connect"}`、`effectClass="mutating_external"`、`implementationRef/permissionSnapshotRef`取captured context、`canonicalInput={schemaVersion:1,currentAttempt,targetFingerprint,request,dispatch}`。输出必须是owner `PersistPreparedEffectResultV1` ok value exact=`record,effectRef,storeRevision`，且`record.state="prepared"`。

PolicyReceipt issue input exact=`{schemaVersion:1,approvalPolicy:<captured>,capability:{kind:"network",operation:"connect"},target,rules:<captured>,ttlMs:<captured>,idempotencyKey}`。只接受exact `PolicyReceiptSnapshotV1` keys=`schemaVersion,receiptVersion,ref,evaluatorVersion,decision,reasonCode,hard,capability,targetFingerprint,rulesFingerprint,issuedAtMonotonicMs,expiresAtMonotonicMs,status,receiptDigest`，并要求`receiptVersion="policy-receipt-v1"`、`evaluatorVersion="policy-v1"`、`status="active"`、capability/targetFingerprint逐字匹配；decision只能`allow|ask|deny`且reason必须属于accepted evaluator闭集。任何extra/malformed/expired/revoked/decision-reason drift都停止后续owner并返回closed unavailable/error，不自行重评或签ref。

Policy `deny`时必须立即调`persistPreparedEffectTerminalV1`，root exact=`store:<captured>,runtimeOwner:<captured>,command,idempotencyKey`，command exact=`{kind:"deny",effectRef:<prepared current ref>,reasonCode:"policy-denied"}`；Policy `ask`也不等M3，以`{kind:"deny",effectRef:<prepared current ref>,reasonCode:"policy-approval-unavailable"}`闭合为`denied`，authority result仍分别为`deny`与`ask/POLICY_RULE_ASK`。两路均验证accepted terminal exact value与reason，Fence/Sandbox/network calls全为0。

Policy `allow`后的所有可失败prerequisite必须在authorize前完成。先调用`sandbox.capabilities({schemaVersion:1})`；current accepted `{osAdapter:"none",provenBoundaries:[]}`稳定`unavailable/SANDBOX_UNAVAILABLE`、apply/assert/Fence/authorize/network均0。否则依次`sandbox.apply({schemaVersion:1,rootRef,mode,expectedCapabilityDigest,ttlMs,idempotencyKey})`与`sandbox.assert({schemaVersion:1,ref,rootRef,mode,expectedCapabilityDigest})`；assert只验证lease/root/mode/capability并返回active snapshot。令`plannedDispatchingEffectRef`为prepared ref同kind/id、revision精确加2（overflow先fail closed）；计算`executeFenceInputHash=sha256(UTF8("prologue-model-network-execute-v1\0" + currentAttempt.attemptRef.id + "\0" + decimal(currentAttempt.attemptRef.revision) + "\0" + dispatch.dispatchFingerprint))`，再调用`dispatchFences.issue({schemaVersion:1,effectRef:plannedDispatchingEffectRef,effectRevision:plannedDispatchingEffectRef.revision,inputHash:executeFenceInputHash,idempotencyKey})`并inspect active exact triple。Fence可在Effect authorize前签发，因为它只绑定未来唯一expected revision，producer在authority返回前必须证明Effect实际到达该exact ref；若未到达，Host execute不可达。

Sandbox与Fence均active后，producer由dispatch idempotency key确定性派生revision-1 `authorityBindingRef`，调用`dispatchAuthority.bindPrepared` exact提交该stable ref、current prepared Attempt、Sandbox lease、Policy receipt、revision-1 original Effect、Fence与dispatch fingerprint；只接受029 owner存储的same immutable refs、`authorityBindingDigest`、receipt digest与`bound@1` revision。bound commit确认后才调用`persistPreparedEffectAuthorizeByPolicyV1`，其successor exact ref原样交`persistEffectBeginDispatchV1`，再以owner返回的current exact ref验证`dispatching+fenceRef`；最后network prepare只assert同一stable bound。authority authorized返回stable ref/digest、original prepared ref与owner-returned current ref。JS验证cross-owner receipts，Host仍在network touch前live-check，Host是最终安全边界。

每个owner key用accepted authority tag/frame派生，stage闭集=`effect-prepare|policy-issue|policy-revoke|effect-deny|effect-ask|sandbox-apply|sandbox-revoke|fence-issue|fence-revoke|effect-authorize|effect-begin-dispatch|effect-prepared-cancel|effect-settle-success|effect-settle-failure|effect-reconciliation|effect-reconcile-success|effect-reconcile-failure`。authorize之前失败才允许按`fence revoke→sandbox revoke→policy revoke→persistPreparedEffectTerminalV1(cancel prepared,"authority-preparation-failed")`逆序cleanup；`persistPreparedEffectTerminalV1`绝不接authorized/dispatching ref。authorize后不得撤销Effect或伪称clean：authorize response-loss先同key replay，再exact inspect expected authorized与prepared refs；prepared可retry authorize，明确放弃时才按上述cleanup，authorized必须保留Policy/Sandbox/Fence并resume begin-dispatch。begin-dispatch response-loss先同key replay，再exact inspect expected dispatching/authorized refs；authorized只resume，dispatching直接返回authority，unknown保留全部refs并返`AUTHORITY_OUTCOME_UNKNOWN`，绝不network execute。

Port `inspectBinding` exact root=`schemaVersion,authorityBindingRef`，success exact十三键=`schemaVersion,kind,authorityBindingRef,authorityBindingDigest,attemptRef,sandboxLeaseRef,policyReceiptRef,originalPreparedEffectRef,dispatchFenceRef,dispatchFingerprint,phase,receiptDigest,storeRevision`；它只委托029 durable adapter并closed decode，不调用10-011、不重建digest、不调用legacy ModelNetwork preparation inspect。Port `complete` exact root=`schemaVersion,currentAttempt,authorityBindingRef,authorityBindingDigest,originalPreparedEffectRef,currentEffectRef,dispatchFenceRef,dispatchFingerprint,idempotencyKey`，不含observation/dispatch receipt；current Attempt允许`dispatched|unknown|cancelled`。Host只按stable binding inspect，current Effect ref只交accepted Effect owner。prepared recovery由same caller key只重建stable binding，先调用authority `inspectBinding`取得stored digest/original Effect facts，再以stored original ref调用`effectLineage.inspectCurrent`取得owner-confirmed current exact ref，最后交`recoverPrepared`；命中bound后Model以CTR-092 fixed terminal fingerprint/domain-separated key调用accepted Session cancel，owner receipt证明current cancelled pair后才complete。complete按owner-confirmed Effect state执行prepared terminal cancel、authorized resume begin→settle failed、dispatching settle failed或terminal replay，再Fence→Sandbox→Policy cleanup；该分支prepare/network/mark/execute=`0`。new Runtime只发inspection，不获得Host mutation权。

Host `known_not_dispatched|dispatched_terminal`调用`persistEffectSettleV1` exact command；`active|unknown`调用`persistEffectRequireReconciliationV1`，later-known以expected reconciliation ref调用`persistEffectReconcileSettleV1`。inspection transport/wire loss不得合成unknown、digest或citation，必须保留/提交Effect reconciliation并以same binding重试。settle/reconcile response-loss只同key replay并inspect exact expected next ref/state。Effect succeeded/failed后再按`fence-revoke→sandbox-revoke→policy-revoke`完成known cleanup才返回`settled`；cleanup loss保留terminal Effect并返回lifecycle unknown，same complete重入owner replay/inspect后续清理。reconciliation-required期间不revoke；later-known reconcile-settle后再同序revoke。Effect terminal/reconciliation durable前不得Model terminal。五个prepare result仍回显fingerprint/digest；authority digest只读CTR-092并由Model复算。

crash window逐字冻结：bind commit前stable lookup missing只same-key恢复未commit步骤；bind commit后、return前后或markDispatched未commit时，Effect owner按original id投影prepared current ref→recoverPrepared bound→Session cancel→complete，zero execute；markDispatched commit已发生则current dispatched→同一stable binding normal inspect/complete，仍不自动execute；mark applied后execute前crash由同一row bound/known-not-dispatched收口。authorize/begin/settle/reconcile loss的current exact ref只沿owner successor result传递或由10-011 reinspect，不查latest、不算revision。new Runtime只inspection；active跨attested Host epoch时unknown CAS由029 owner内部完成。

### 4.2 trusted construction root、opaque binding 与 lifecycle

唯一binding path固定为`m2-runtime.ts#createM2ModelRuntimeAttachmentV1`，它是trusted construction root：public `createRuntime` 只接closed options/preset，不接任何Port、identity或binding；root在一次validated ready Host attachment的同一个同步局部scope内固定创建029 durable dispatch authority adapter与10-011 Effect lineage Port，再创建实现`prepare/inspectBinding/recoverPrepared/complete`并捕获两者的authority producer，最后立即调Model source-internal binding factory。raw inputs不进入registry/public options/cache/persistence，不从caller重建；结构identity/Port provenance不由WeakSet虚假证明。

Model factory只做closed copy/capture与私有brand+WeakSet+WeakMap membership；plain copy/structured clone/type cast不是member，post-factory替换raw identity/Port/method不影响captured receiver。不再声称可在Model模块边界检测“相同identity+旧/替换Port”。binding只process-local且与attachment同寿命：任一attach失败、Host quarantine、Runtime进入stopping或Model detach时，先关public Runtime gate，再调用`invalidateM2AcceptedModelRuntimeBindingV1`，然后逆序cleanup；失效不可逆。gate关闭后的new public call唯一由01在进入Model前返`RUNTIME_NOT_READY`；已穿过gate的source creation/new start/in-flight在观察到invalidated binding时唯一Model映射是`RECONCILIATION_REQUIRED`，后续authority/Host call=0。restart/re-handshake创建新Runtime/new binding，旧binding不可序列化、恢复或激活。所有attachments成功后才原子publish四facade；不能publish partial Model。

binding payload逐项捕获Host `prepare/execute/inspect/cancel`、authority `prepare/inspectBinding/recoverPrepared/complete`与Effect lineage `inspectCurrent`的own-data method + original receiver；任何方法缺失/extra/accessor/inherited/Proxy在factory时拒绝，运行时不重读。

### 4.3 Session safe Host capability truth producer

唯一producer path固定为`packages/sdk/src/composition/m2-runtime.ts#createM2SessionHostCapabilityTruthProducerV1({truth})`。`truth`只能由本次`validateHostHandshakeReceipt`成功结果投影，exact safe shape为`{schemaVersion:1,manifestDigest,negotiatedDigest,capabilities:[{id,major:1,minor}]}`：digest为lowercase SHA-256；capability id服从accepted Host grammar、UTF-8 `1..128`bytes、按UTF-16 code-unit严格升序且唯一；minor为`0..65535`safe integer。projection在factory前从同一次receipt closed copy，去掉command IDs、hostInstanceId、platform、attestation、identity proof与所有raw alias。

factory只接受exact own-data `{truth}`，不接受Host、receipt、Runtime或callback。返回的`M2SessionHostCapabilityTruthPortV1.inspect({signal?})`在pre-abort时抛既有`RECOVERY_STATUS_CANCELLED`且read count=`0`；否则每次返回fresh deep-frozen copy，任何caller mutation不影响后续结果。producer仅在ready attachment lifetime内可调用；任一attach失败、Host quarantine、Runtime stopping或detach时，Runtime gate先关闭，之后Session recovery调用稳定`RUNTIME_NOT_READY`且truth inspect=`0`。restart/re-handshake必须从new receipt创建new producer；旧producer不可序列化、更新或reactivate。该producer只提供capability observation，不拥有Session recovery digest、classification或Host capability authority。

### 4.4 trusted composition import map

`packages/sdk/src/composition/m2-runtime.ts` 是唯一 production construction root。它 import **owner adapter factories**，不得从各模块 `*/core/index.ts` 取生产 factory，也不得把那些 factory 回写进 core barrel。Types 与 owner helpers 可以从各模块 `core/index.ts` 取。NodeNext specifier 用 `.js`。

| 角色 | 生产 factory（adapter only） | Types / helpers |
|---|---|---|
| Function source | `../function/adapters/m2-function-source.js` `createM2ProductFunctionSourceV1`。05-021 明确不把它投影到 `function/core/index.ts`；本 WO 不得“补”该 export。 | `M2ProductFunctionSourceV1`、`M2ProductFunctionFactoryDependenciesV1`、`M2ProductFunctionRunInputV1`、`M2ProductFunctionTerminalV1`、`M2ProductFunctionEvidenceV1` from `function/core/index.ts`。`createM2ProductFunctionRuntimeV1` 是 Function-internal；composition 不直接调用。 |
| Function catalog | ITEM-05-consented `../function/adapters/product-function-admin-repository.js` `createProductFunctionRepositoryAdapterV1` 实现 `ProductFunctionRepositoryPortV1`（Admin ledger 模式与 `createContractRepositoryAdapterV1` 同构）。composition 只注入 `Pick<ProductFunctionRepositoryPortV1,"get">`。禁止 `functions: contracts`。 | `ProductFunctionRepositoryPortV1` from `function/core/index.ts` |
| Session/Operation kit | ITEM-04 production composition **only** `../composition/item04-result-resource-application.js` 新增 named export（同文件，已是 `session-state-event-resource` 唯一 delegationBoundary）。`m2-runtime.ts` 只消费其返回的 session/operation/event/resultResource/recovery 对象。 | Session source types from Session adapter/public |
| Model source / binding | `../model/adapters/m2-model-call-source.js` `createM2ModelCallSourceV1`、`createM2AcceptedModelRuntimeBindingV1`、`invalidateM2AcceptedModelRuntimeBindingV1` | `M2ModelCallSourceV1`、`M2AcceptedModelRuntimeBindingV1`、`M2ModelCallFactoryDependenciesV1`、authority Port types from `model/core/index.ts` |
| Model durable authority | `../model/adapters/tauri-model-network.js` `createTauriModelNetworkDurableDispatchAuthorityPortV1` | `M2ModelNetworkDurableDispatchAuthorityPortV1`、`ModelNetworkHostPort` from owner/core types |
| Model schema resolvers | `../model/adapters/m2-model-call-schema-resolution.js` `createM2FrozenToolSchemaResolverV1`、`createM2StructuredOutputContractResolverV1` | resolver Port types from `model/core/index.ts`。03-038 `replayByKey` 仍 Model-internal；composition 只把 freeze/read ports 注入 source deps，不重实现 replay。 |
| Session | `../session/adapters/m2-session-source.js` `createM2SessionSourceV1`。满足其 required `recovery` dep 时只调用 Session owner `../session/adapters/m2-session-recovery.js` `createM2SessionRecoveryStatusApiV1`，不另建 recovery owner。 | `M2SessionSourceV1` / `M2SessionRuntimeV1`、`M2SessionHostCapabilityTruthPortV1`、`M2SessionHostCapabilityTruthV1` from Session public/core index。`createM2SessionHostCapabilityTruthProducerV1` 由本 WO 写在 `m2-runtime.ts`。 |
| AppData | `../app-data/adapters/m2-app-data-source.js` `createM2AppDataSourceV1`。不得注入 `createAtomicM2AppDataRecoveryTrackerV1`；tracker 由 source 内部构造。 | AppData source/facade types from `app-data/core/index.ts` |
| Effect lineage | **only** `../agent/core/index.js` `createEffectCurrentLineagePortV1`（exact method `inspectCurrent`） | `EffectCurrentLineagePortV1` from the same core index |
| Effect persist helpers | **only** `../agent/core/index.js` 下列七个 named export（ITEM-10-consented barrel；本 WO 只允许在 `agent/core/index.ts` 增加这些 re-export，不得改 application/domain） | 禁止 `composition → agent/core/application/**` |

Function factory 捕获 Model Pick `prepare|resume|abandon` only。composition 为 Function 路径构造该 Pick，且不得为 Function 调用 Model `start`。`M2ModelCallSourceV1` 仍含 legacy `start`；Model facade 的 typed Model 调用可以保留 `start`，与 Function 的 prepared-call 路径并存。CTR-040 / §1 要求一次 typed Function **与** Model 调用，故两条都要接，不得删 `start` 也不得让 Function 走 `start`。

ITEM-10 persist helpers 已存在于 `packages/sdk/src/agent/core/application/persist-*.ts`，但 **尚不在** `agent/core/index.ts`。R-F `foreignDeep` 禁止 production `composition → agent/core/application`。testing `mock-effect-ledger.ts` 不是合法生产路径。本 revision 授予 ITEM-10-consented barrel：allowlist 加入 `packages/sdk/src/agent/core/index.ts` **仅**增加下列 named re-export（与已有 `createEffectCurrentLineagePortV1` 同一 seam），不得改 application/domain、不得新增 persist 逻辑/codec/decoder/Store 直读：

```ts
export { persistPreparedEffectV1 } from "./application/persist-effect.js";
export { persistPreparedEffectTerminalV1 } from "./application/persist-effect-terminal.js";
export { persistPreparedEffectAuthorizeByPolicyV1 } from "./application/persist-effect-authorize.js";
export { persistEffectBeginDispatchV1 } from "./application/persist-effect-begin-dispatch.js";
export { persistEffectSettleV1 } from "./application/persist-effect-settle.js";
export { persistEffectRequireReconciliationV1 } from "./application/persist-effect-reconcile.js";
export { persistEffectReconcileSettleV1 } from "./application/persist-effect-reconcile-settle.js";
```

`m2-runtime.ts` 只允许：

```ts
import {
  createEffectCurrentLineagePortV1,
  persistPreparedEffectV1,
  persistPreparedEffectTerminalV1,
  persistPreparedEffectAuthorizeByPolicyV1,
  persistEffectBeginDispatchV1,
  persistEffectSettleV1,
  persistEffectRequireReconciliationV1,
  persistEffectReconcileSettleV1,
} from "../agent/core/index.js";
```

禁止 composition import `agent/core/application/**`。禁止把 adapter factories 提升到 module core index。这不是第二 Effect 写 owner：persist 实现与状态机仍只在 ITEM-10 application files。

### 4.6 Session mutation owner 与 Function catalog

`check-write-owners` 对当前 `m2-runtime.ts#createM2Adapters` 报 `RF_GATE_MUTATION_OWNER_INVALID: candidate-delegate-unresolved:...#SessionRepository`。`session-state-event-resource.delegationBoundaries` 恰好是 `packages/sdk/src/composition/item04-result-resource-application.ts`。本 revision 不把 `m2-runtime.ts` 或 `architecture.md` 列入 mutation family。

修复：

1. 在 `item04-result-resource-application.ts` **新增** named composer（保留现有 `composeTauriItem04ResultResourceApplication` 签名，以免 ITEM-04 回归）。新 composer 在该文件内调用 `createAtomicSessionRepository` / `createOperationRepository` / `createSessionApplicationService` / `createOperationApplicationService` / `createEventJournalStore` / 既有 ResultResource compose，并返回 closed session/operation/event/resultResource/recovery 依赖对象。
2. `m2-runtime.ts` 只 import 该 composer。源码不得出现 `createAtomicSessionRepository`、`createOperationRepository`、`createSessionApplicationService`、`createOperationApplicationService`、`createEventJournalStore`。
3. Function catalog：新增 `packages/sdk/src/function/adapters/product-function-admin-repository.ts`，export `createProductFunctionRepositoryAdapterV1`，Admin ledger 与 `createContractRepositoryAdapterV1` 同构。`function-core-boundary.test.ts` 把它登记进 `REGISTRY_ADAPTERS`（不得放宽 tiny-adapter predicate）。composition 用它的 `get`，不得把 Contract repository 当作 Function catalog。
4. ITEM-06-consented graph：`packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json` 的 `graph.kinds` 增加一行 `{kind:"product-function", ownerItem:"ITEM-05", writeOwner:"packages/sdk/src/function/adapters/product-function-admin-repository.ts", delegates:[]}`。不改 genericWriters/kitWriters，不加 deny 例外。
5. ITEM-02/architecture 定点：`docs/product/architecture.md` 的 `atomic-store-primitive.delegationBoundaries` **只追加** `packages/sdk/src/function/adapters/product-function-admin-repository.ts`。禁止改其他 family、禁止把 `m2-runtime.ts` 或 `composition/**` 以外的新 root 写入 `session-state-event-resource`。

这不是第二 Session/Function 写 owner：Session mutation 仍在 ITEM-04 adapters/application（经既有 composition delegate 调用）；Function catalog mutation 仍在 Function adapters；Admin mutation 经 CTR-ITEM-06-009 已登记 writeOwner。

### 4.5 frozen Elsewhere consumer

GOAL M2 要求 Elsewhere **或** FlyLeaf 至少一个真实消费者。本 revision 冻结 Elsewhere，不再等待用户在两者之间选择。

| 项 | 冻结值 |
|---|---|
| Repo | `../elsewhere`（absolute `/Users/oreal/adeptify-home/repos/elsewhere`） |
| Freeze SHA | `690b87a1fddc083cbcb1803346ba1301e8b3db2a`（冻结时 disk HEAD） |
| 禁止使用 | ITEM-30 lock SHA `ebd723d0c14b4925b475939fc797decb29bb31b2`（过期，不得当 freeze SHA） |
| 最小调用文件 | `../elsewhere/src/core-adapter/create-elsewhere-runtime.ts`（`createClientCoreRuntime` / Tauri Host） |
| | `../elsewhere/src/core-adapter/create-core-product-journey-ai.ts`（contracts + ProductFunctions） |

这两份文件当前仍依赖 `file:../adeptify/.../client-core`。这是预期起点：本 WO 把它们迁到 `@prologue/sdk` public `createRuntime`。ITEM-30 lock 只是 audit snapshot，不是本 WO freeze SHA。实现后 Elsewhere HEAD 会前进；freeze SHA 是开工基线，不是实现后仍必须保持的 HEAD。

in-tree smoke `examples/finite-ai-workflow/**` **由本 WO 创建**（当前 `examples/` 只有 `clean-consumer/`）。它不能替代 Elsewhere 最小文件，也不得与已存在的 `examples/clean-consumer` 混淆。FlyLeaf 不在本 WO allowlist。

## 5. Contract

`CTR-ITEM-01-040` / `BEH-ITEM-01-023`：

### CTR-ITEM-01-040

- **Surface：** public root 导出 `createRuntime` 与 M2 Runtime type；`/model`、`/session`、`/function`、`/app-data` 导出 owner facade types，不导出 repository/adapter/test seam。trusted construction root 与 authority/Session producers 只存在于 `packages/sdk/src/composition/m2-runtime.ts`。composition 只 import §4.4 所列 owner **adapter** factories（`m2-*-source.ts`、`tauri-model-network.ts`、`m2-model-call-schema-resolution.ts`、`m2-session-recovery.ts`）；core index 仅 types 与 owner helpers，不含生产 factory。`createEffectCurrentLineagePortV1` 与七个 persist helpers 只从 `agent/core/index.ts` 取。本 WO 对 `agent/core/index.ts` 的唯一许可是 ITEM-10-consented named re-export 那七个 persist 函数；禁止 `composition → agent/core/application/**`。Function catalog 的 ITEM-06 许可是 `FX-ITEM-06-006` `product-function` kind 行；atomic-store 许可是 `atomic-store-primitive.delegationBoundaries` 追加 `product-function-admin-repository.ts` 一条。
- **输入 / 输出：** public input 是 closed M2 preset/options；不接受 caller 注入 adapters、registry、facade、fingerprint、authority refs、binding 或 feature Port。Runtime ready 后 exact 四 facade：`model`、`session`、`functions`、`appData`；其对象 identity 与 lifecycle 绑定，不能跨 Runtime 混用 refs。Function 路径只把 Model source 的 `prepare|resume|abandon` Pick 注入 `createM2ProductFunctionSourceV1`，composition 不得为 Function 调用 `start`；legacy Model `start` 可留在 Model facade，以完成 typed Function/Model 调用。root self-package 与 subpath imports 都映射到 accepted source/public entrypoint；无 deep import/workspace link。errors/events/receipts 有界且脱敏；ResultResource body 按 handle 读取。
- **稳定错误：** shutdown 后业务方法稳定 `RUNTIME_NOT_READY`。authority/Session/Function/AppData 稳定错误沿用各 owner 闭集；composition 不发明第二套产品错误码。Host/Provider 条件缺失必须明确为未运行，不得替换成 Mock 声称通过。
- **Mock / 消费方：** Mock 只跑相同 schema/order/error conformance，不证明 Host/Effect durability。in-tree smoke `examples/finite-ai-workflow/**` 由本 WO 创建，不是 GOAL M2 真实消费者。GOAL 真实消费者冻结为 Elsewhere `../elsewhere`（absolute `/Users/oreal/adeptify-home/repos/elsewhere`）@ `690b87a1fddc083cbcb1803346ba1301e8b3db2a`；禁止使用 ITEM-30 过期 SHA `ebd723d0c14b4925b475939fc797decb29bb31b2`。最小调用文件恰为 `../elsewhere/src/core-adapter/create-elsewhere-runtime.ts` 与 `../elsewhere/src/core-adapter/create-core-product-journey-ai.ts`。`examples/clean-consumer` 已存在，不得与 finite-ai-workflow 或 Elsewhere 最小文件混淆。
- **版本：** 设计修订 `7`；新增 additive M2 surface；移除/改名/扩大 caller authority 为 breaking。改变 §4.4 adapter import 路径、persist barrel 投影、§4.5 consumer repo/path/SHA、§4.6 Session composer / Function catalog adapter / FX-ITEM-06-006 kind 行 / `atomic-store-primitive.delegationBoundaries` 追加路径、producer path/dependencies/order、trusted binding/safe truth、失效时点或 owner digest 为 breaking。Model 段仍对齐 CTR-ITEM-03-092 revision 14。禁止把 `m2-runtime.ts` 写入任何 mutation family。

- Model authority Port唯一production orchestration、029 durable Host inspection装配、trusted-root opaque binding与先失效后detach lifecycle必须逐字满足§4.1/4.2；01不生产四态/digest，`PrologueHost` shape/API不变。
- Session Host capability truth唯一production producer、safe projection与ready-lifetime gate必须逐字满足§4.3；Session recovery digest/classification仍只归ITEM-04 owner builders。
- Model terminal `receiptDigest`沿用CTR-ITEM-03-092唯一tag/preimage/时点；composition不重算第二种digest、不把它当Host authority。

## 6. 行为与边界

允许修改仅限：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/src/composition/{capability-presets.ts,runtime-contract.ts,create-runtime.ts,item04-result-resource-application.ts}
packages/sdk/src/agent/core/index.ts
packages/sdk/src/function/adapters/product-function-admin-repository.ts
packages/sdk/test/item-05/function-core-boundary.test.ts
packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json
docs/product/architecture.md
packages/sdk/src/{package-info.ts,model-p0.ts,session-p0.ts,function-p0.ts,app-data-p0.ts}
packages/sdk/package.json
packages/sdk/etc/sdk.api.md
packages/sdk/test/item-01/m2-runtime-composition.test.ts
packages/sdk/test/item-01/m2-installed-consumer.test.ts
scripts/build-sdk-rc.mjs
scripts/test-clean-consumer.mjs
examples/finite-ai-workflow/**
../elsewhere/src/core-adapter/create-elsewhere-runtime.ts
../elsewhere/src/core-adapter/create-core-product-journey-ai.ts
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md,roadmap.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-026.md
```

§6 真实 consumer 已在 revision 4 冻结；revision 5 关闭 persist barrel；revision 6 关闭 Session mutation-owner；revision 7 授予 Function catalog 的 ITEM-06 graph 与 atomic-store delegate。`item04-result-resource-application.ts` 只允许新增 named composer，不得改变既有 `composeTauriItem04ResultResourceApplication` 签名。`product-function-admin-repository.ts` 只实现 Function catalog Port。`function-core-boundary.test.ts` 只登记新 adapter，不得放宽 tiny-adapter。`architecture.md` 只追加 `atomic-store-primitive.delegationBoundaries` 一条 exact 路径。`FX-ITEM-06-006` 只增加 `product-function` kind 行。禁止改 Host contract/Rust/ACL、M3 files、其他 mutation family、release workflow、以及除 `agent/core/index.ts` 七个 persist re-export 以外的各模块 `core/**`。

## 7. 验收

clean tarball offline install；root/self/subpath public imports；real Runtime handshake；typed call与AppData CRUD/query；normal/deny/ask/unavailable/authority-error/timeout/cancel/provider fail/crash/restart；facadeBound truth；ResultResource/Usage/Receipt refs；shutdown fence；一个真实 consumer。authority literal matrix必须证明trusted root零public Port/identity/binding注入、authority Port exact `prepare,inspectBinding,recoverPrepared,complete`及lineage `inspectCurrent` capture、Model source调用顺序为authority inspect→lineage inspect→recover/complete、legacy Host preparation inspect不能替代、Effect allow顺序为Sandbox→planned Fence→durable bound→authorize→begin-dispatch、successor exact ref owner传递、restart lineage owner projection、prepared bound recovery为Session cancel→complete且execute=0、同一stable Host row、new Runtime只inspect、每个crash windowsame-key/exact-ref、fixed Host inspect→Effect settle/reconciliation、binding lifecycle与terminal digest稳定。Host row真实性由029 Rust/SQLite gates证明，Effect lineage真实性由10-011 gates证明，01 Mock不计durability。Session truth matrix不变。

## 8. 失败与恢复

任一 attach 失败不得 publish partial facade；Model binding先失效，逆序cleanup每个最多一次。Effect仍prepared才可revoke Fence/Sandbox/Policy并cancel；authorized/dispatching必须保留owner refs并resume begin-dispatch或settle/reconcile。authority或调用结果unknown保留reconciliation facts/refs且不network execute。包/consumer gate不读取仓库source，临时目录清理不影响用户工作树。

## 9. 开工顺序

模块 WOs 均已 `done/accepted`，revision 4 已冻结 exact Elsewhere consumer path 与 adapter/persist import map。实现顺序：trusted-root authority producer/opaque binding（`m2-runtime.ts`）→ current registry/attachments → public façade/API/package → in-tree `examples/finite-ai-workflow` smoke 与 clean consumer/restart → 迁移冻结的两份 Elsewhere 最小调用文件 → fresh review → `WO-ITEM-24-015`。当前 `ready/ready`。

## 10. literal 验证命令

实现者必须逐字运行：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/m2-runtime-composition.test.ts packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-operation-ref.test.ts packages/sdk/test/item-04/m2-session-source.test.ts packages/sdk/test/item-04/m2-session-recovery.test.ts packages/sdk/test/item-05/m2-function-production.test.ts packages/sdk/test/item-05/m2-function-recovery.test.ts packages/sdk/test/item-27/m2-app-data-source.test.ts packages/sdk/test/item-27/m2-app-data-recovery.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/m2-installed-consumer.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
node scripts/build-sdk-rc.mjs
node scripts/test-clean-consumer.mjs
git diff --check -- packages/sdk/src/composition/m2-runtime.ts packages/sdk/src/composition/capability-presets.ts packages/sdk/src/composition/runtime-contract.ts packages/sdk/src/composition/create-runtime.ts packages/sdk/src/composition/item04-result-resource-application.ts packages/sdk/src/agent/core/index.ts packages/sdk/src/function/adapters/product-function-admin-repository.ts packages/sdk/test/item-05/function-core-boundary.test.ts packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json docs/product/architecture.md packages/sdk/src/package-info.ts packages/sdk/src/model-p0.ts packages/sdk/src/session-p0.ts packages/sdk/src/function-p0.ts packages/sdk/src/app-data-p0.ts packages/sdk/package.json packages/sdk/etc/sdk.api.md packages/sdk/test/item-01/m2-runtime-composition.test.ts packages/sdk/test/item-01/m2-installed-consumer.test.ts scripts/build-sdk-rc.mjs scripts/test-clean-consumer.mjs examples/finite-ai-workflow docs/items/ITEM-01-repository-governance/README.md docs/items/ITEM-01-repository-governance/plan.md docs/items/ITEM-01-repository-governance/contract.md docs/items/ITEM-01-repository-governance/behavior.md docs/items/ITEM-01-repository-governance/roadmap.md docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-026.md
git -C ../elsewhere diff --check -- src/core-adapter/create-elsewhere-runtime.ts src/core-adapter/create-core-product-journey-ai.ts
test -f ../elsewhere/src/core-adapter/create-elsewhere-runtime.ts
test -f ../elsewhere/src/core-adapter/create-core-product-journey-ai.ts
rg -n 'createM2ModelNetworkAuthorityPreparationPortV1|createTauriModelNetworkDurableDispatchAuthorityPortV1|createEffectCurrentLineagePortV1|inspectCurrent|prepare|inspectBinding|recoverPrepared|complete|persistEffectBeginDispatchV1|persistEffectSettleV1|persistEffectRequireReconciliationV1|persistEffectReconcileSettleV1|M2ModelNetworkDurableDispatchAuthorityPortV1|prologue-m2-model-network-effect-receipt-v1|createM2ModelRuntimeAttachmentV1|createM2AcceptedModelRuntimeBindingV1|invalidateM2AcceptedModelRuntimeBindingV1' packages/sdk/src/composition/m2-runtime.ts
rg -n 'from "\.\./function/adapters/m2-function-source\.js"|from "\.\./model/adapters/m2-model-call-source\.js"|from "\.\./model/adapters/tauri-model-network\.js"|from "\.\./session/adapters/m2-session-source\.js"|from "\.\./app-data/adapters/m2-app-data-source\.js"|from "\.\./agent/core/index\.js"' packages/sdk/src/composition/m2-runtime.ts
if rg -n 'agent/core/application' packages/sdk/src/composition/m2-runtime.ts; then exit 1; fi
if rg -n 'createAtomicSessionRepository|createOperationRepository|createSessionApplicationService|createOperationApplicationService|createEventJournalStore' packages/sdk/src/composition/m2-runtime.ts; then exit 1; fi
if rg -n 'from "\.\./function/core/index\.js".*createM2ProductFunctionSourceV1|createM2ProductFunctionSourceV1.*from "\.\./function/core/index\.js"|createM2ModelCallSourceV1.*from "\.\./model/core/index\.js"|createM2SessionSourceV1.*from "\.\./session/core/index\.js"|createM2AppDataSourceV1.*from "\.\./app-data/core/index\.js"' packages/sdk/src/composition/m2-runtime.ts; then exit 1; fi
if rg -n 'model/|ModelNetwork|M2AcceptedModelRuntimeBinding' packages/sdk/src/host/contract.ts; then exit 1; fi
```

`m2-runtime-composition.test.ts`必须literal断言factory/authority Port `prepare,inspectBinding,recoverPrepared,complete`与lineage Port `inspectCurrent` exact keys/capture、authority inspect→lineage inspect→recover/complete调用顺序、legacy Host preparation inspect call=`0`、stable authority binding与current Effect ref分离、complete无observation、五prepare variants、Effect prepare→Policy→deny/ask或Sandbox→planned Fence→durable bound→authorize→begin-dispatch、Host none unavailable、prepared-only cleanup、authorize/begin response-loss owner exact refs、fixed durable Host inspect closed four-state→citation tag/preimage→settle/reconciliation、inspection loss不自造Host/Effect fact、settle/reconcile recovery、cross-owner/Host live-check、calls=`0|1`、trusted root/binding lifecycle及Session既有truth矩阵；不得用caseId分派或expected反向配置fake。composition tests 必须证明 §4.4 adapter import（不得从 `*/core/index.ts` 取生产 factory）与 persist named-import 授权。Elsewhere 最小文件必须从 public `createRuntime` 创建 Runtime，不得继续以 Adeptify `file:` workspace 充当 M2 证据。
