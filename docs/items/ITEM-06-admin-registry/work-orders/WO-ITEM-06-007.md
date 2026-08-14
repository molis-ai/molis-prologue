# WO-ITEM-06-007 技术任务书（conformance runner revision 2）

> 这是本 Work Order 的唯一开工入口。实现者只需读取本页与下文列出的 accepted predecessor source；不得从 ACT-008/009/010、领域 registration、聊天记录或旧 candidate 补猜 runner、fixture、frozen-use 或 evidence 语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-007` |
| Design anchor / revision | `admin-conformance-runner-v2` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Frozen design | Plan `1.0.0-rc.14`；Contract `1.0.0-rc.12`；Behavior `1.0.0-rc.13` |
| 唯一执行 blocker | `无`；`WO-ITEM-06-005` 已 `done/accepted` |

**完成说明（2026-08-12）：** exact three-file runner/fixture/test implementation已完成；focused 23/23、M01～M20 20/20、strict TypeScript、source boundary与scoped whitespace均通过。独立Sol最终复审确认scripted/production共用十scenario oracle、固定23-step typed trace、recursive copy/detachment、freeze-disabled阶段隔离及19-key crash/replay/attachment delta全部闭合，结论为`ACCEPT`。

## 当前结论与精确 blocker

Revision 2 已把 production/scripted discriminant、registration descriptor、factory input、typed fixture、required `frozenUse` driver、十类scenario控制顺序、seed/outcome/evidence preimage、七项Host-only exclusions、三文件allowlist、closed case/mutant与direct validation全部冻结，设计状态因此为`ready`。

`frozen-resolution`的完整调用链固定为：

```text
adapter.service.freeze
→ adapter.frozenUse.readBundle
→ adapter.frozenUse.resolveForUse
→ optional adapter.attachments（仅有descriptor时）
```

`frozenUse`只暴露WO-005 accepted typed read/resolve方法，不暴露Store、bundle row/codec、Policy evaluator、approval、dispatch fence、callback invocation、repository handle或test boolean。capability context在本任务中只验证equality binding；runner不声称Policy/dispatch/Host authority。

WO-005 三文件 source 已完成并通过16/16 focused、strict TypeScript及 Grok 独立交叉验收，actual exports与本页第4.1节一致。`WO-ITEM-06-001/002/003/004/005/006`均已`done/accepted`；本页也已`ready/done/accepted`。ACT-008/009/010、十四个domain factory、ITEM-04/10/12与domain registration都不是本任务反向前置；实现仍禁止写shim、`unknown` callback、deep Store access或scripted替代 production adapter。

## 1. 功能与目标

交付一套可被任何Runtime和任何具体Admin领域复用的typed conformance kit，用同一组deterministic scenarios验证**领域已有production adapter/application service**是否与 ITEM-06 Contract/Behavior parity，而不是由kit实现另一套adapter/repository：

- production registration提供exact descriptor和factory；factory只按scenario坐标组装真实typed service、真实owner隔离与现有registry，不接收raw owner/Host/repository override；
- root seed稳定派生十个scenario seed；domain factory按seed返回typed Definition/Patch/Filter/Summary fixture，kit不接收`Record<string, unknown>`或产品entity；
- 覆盖create/get/list/update/delete success、stable error、copy/deep-freeze/no-alias、foreign owner、shared-ledger replay/crash/concurrency、registration-fixed tombstone policy、one-raw-page query、typed freeze/read/use和attachment lifecycle/restart；
- `admin-fixtures.ts`只提供ordered scripted call double来测试runner本身；它没有repository/state machine，结果永远不可进入domain matrix；
- 每次成功run产生frozen machine result、scenario outcome digests、passed CTR/BEH IDs、exact Host exclusions和evidence digest；任一scenario失败不返回partial pass；
- Mock/Memory/scripted结果只证明observable typed semantics或runner自测，不证明cross-process/Host transaction/security。

用户结果是：十四个领域能用同一套runner发现command/error/revision/delete/query/freeze/attachment语义漂移；CI或ITEM-30只能消费明确标为`production_adapter`且`domainMatrixEligible=true`的结果，不能把“测试double跑绿”当production conformance。

## 2. 必要背景与系统边界

### 2.1 Accepted前置与执行门

| 前置 | Accepted source / validation | 本任务只消费的事实 |
|---|---|---|
| WO-ITEM-06-001 | `errors.ts`、`exact-ref.ts`、`snapshot.ts`；focused/strict accepted | 唯一AdminError factory、ExactRef canonical bytes、copy/deep-freeze与snapshot fingerprint；kit不复制policy或SHA |
| WO-ITEM-06-002 | `commands.ts`、`stored-record.ts`、`mutation-service.ts`；17/17 focused + strict accepted | typed create/update、唯一stored-record与shared ledger replay/crash semantics |
| WO-ITEM-06-003 | `queries.ts`；9/9 focused + strict accepted | exact get、one-raw-page typed list与Host cursor pass-through |
| WO-ITEM-06-004 | `delete-policy.ts`、`no-active-reference.ts`、`tombstone.ts`、`delete-service.ts`；22/22 focused + strict accepted | registration-fixed capability/policy、minimal tombstone、generic target-row no-active seam；active reference transaction仍由domain owner证明 |
| WO-ITEM-06-006 | `attachment-registry.ts`；14/14 focused + strict accepted | full descriptor、唯一process-local slot owner、use lease、detach/restart；callback不持久化 |
| WO-ITEM-06-005 | `freeze-service.ts`、`freeze-races-v1.json`、`freeze-service.test.ts`；16/16 focused + strict accepted | exact `freeze/readBundle/resolveForUse`、same-kind bundle与use lease；原唯一执行前置已关闭 |
| CTR/BEH-ITEM-06-001～012 | Item Contract `1.0.0-rc.12` / Behavior `1.0.0-rc.13` | observable typed adapter parity、required frozen-use driver与本页scenario matrix |

执行前逐一确认上述WO状态为完成且actual TypeScript export与Contract exact。缺失或漂移时停止；不从相邻WO、domain代码或测试实现猜alias。

### 2.2 Owner与真实消费者

- **Concrete domain Item：** 唯一拥有Definition/Patch/Filter/Summary schema、codec、validator、repository adapter、reference adapter、application Admin service和production conformance factory。
- **ACT-007：** 只拥有factory/descriptor validation、scenario orchestration、seed/evidence digest、observable assertion与testing-only scripted call double；不拥有任何resource truth。
- **ITEM-02/Host：** 唯一拥有Runtime identity、AtomicStore/CAS、immutable raw cursor window、Clock和真实durability。
- **WO-004/005/006：** 分别唯一拥有reference/tombstone seam、same-kind frozen truth/use decision seam、process-local callback slots。
- **ACT-008：** 唯一聚合十四个production result与两个N/A assertions；本任务不写matrix。
- **ACT-009：** 唯一做repository bypass的source/import architecture gate；本任务只验证factory暴露面没有writer handle，不替代静态graph proof。
- **消费者：** 14个domain registration tests、ACT-008 matrix和CI；App/Agent/ITEM-30不直接调用runner或拿generic service/repository handle。

### 2.3 明确不做

- 不实现production adapter、repository、stored-record codec、ledger、cursor、reference index、frozen registry、attachment registry、Clock/Host adapter或domain fixture schema。
- 不提供public generic Admin CRUD，不从`@prologue/sdk` App-friendly root导出，不改package/API report；ACT-010才拥有final testing/public export。
- 不让factory input包含`OwnerScope`、runtimeInstanceId、Store/repository handle、policy/capability、Clock、cursor、callback Map、Host claim或product DTO。
- 不用scripted double、MemoryHost或JS Map/mutex冒充cross-process durability、cursor unforgeability、reference/freeze/dispatch transaction或sandbox/secret enforcement。
- 不向domain factory增加active-reference create/remove、Store seed/purge、dispatch或Policy测试Port；某领域无法经现有application surface构造的reference race不在generic result中标pass，由该domain owner的Contract/source test和ACT-008 source review负责。
- 不自动repair/reset/purge adapter state，不物理删除row，不重放external effect，不把failure换seed再跑。
- 不保存definition/patch/filter/summary正文、owner、cursor、callback、raw cause/stack/path到evidence。

## 3. 架构位置与调用链

### 3.1 Production conformance

```text
Domain registration test / CI
→ domain-owned AdminConformanceProductionAdapterFactory
   （真实Runtime composition派生owner；真实domain typed application service）
→ ACT-007 runAdminConformanceKit
→ fixed scenario seed + factory.create(fresh primary/foreign/restart + fault point)
→ adapter.fixture（typed data only）
→ adapter.service create/update/delete/get/list/freeze
→ adapter.frozenUse readBundle/resolveForUse
→ domain application/state machine → existing Port/Host adapter → receipt/error
→ adapter.attachments（仅capability存在；唯一WO-006 registry）
→ adapter.inspectDurableState（read-only bounded digest projection）
→ scenario observations/digests → frozen production result
→ ACT-008 domain matrix / CI
```

### 3.2 Runner self-test

```text
conformance-kit.test.ts
→ createScriptedAdminConformanceFactory（ordered typed return/error steps）
→ runAdminConformanceScriptedSelfTest
→ 验证runner接受correct trace、拒绝wrong trace/claim expansion
→ result evidenceKind=scripted_test_double_self_test
   domainMatrixEligible=false / passedContractIds=[CTR-ITEM-06-007]
```

Scripted double只按单调index消费预先深冻结的typed steps并记录bounded call tag/count；它不根据current state计算任何receipt、revision、filter、policy、cursor、bundle或lease，不使用Map/Store/Clock/Host/file，也没有restart persistence。

| 目标文件 | 唯一职责 | 输入 → 输出 | 副作用边界 |
|---|---|---|---|
| `packages/sdk/src/testing/admin-conformance.ts` | exported typed descriptor/factory/result、required frozen-use driver、closed validation、scenario runner、observation/evidence digest与stable setup/security failure | production/scripted factory + root seed → production或self-test result | 调用factory与被测typed application surface；不直接I/O、写repo或mint Host fact |
| `packages/sdk/src/testing/admin-fixtures.ts` | fixed scenario/case order、seed helper、synthetic typed fixture builder、ordered scripted factory | safe root seed + closed typed script → test-only factory | 仅process-local frozen arrays + one monotonic call index；无Map/resource state owner |
| `packages/sdk/test/item-06/conformance-kit.test.ts` | runner self-conformance、literal seed/evidence vectors、wrong trace/claim/type/runtime boundary tests | production module + scripted double → assertions | 不产生domain pass、Host evidence、JSON fixture或artifact |

## 4. 技术逻辑

### 4.1 Exact exported surface与import边界

实现必须逐字遵循`contract.md`中的以下surface，不得在执行时改名、增删optional或再包一层generic bag：

- `AdminConformanceCapability/ScenarioId/FaultPoint/HostClaim/ExcludedHostClaims`；
- `AdminConformanceDescriptor/FactoryInput/ExpectedErrorCaseId/ScenarioFixture/DurableProjection`；
- `AdminConformanceFrozenUseDriver/Adapter`；
- `AdminConformanceProductionAdapterFactory`与`AdminConformanceScriptedAdapterFactory`；
- `AdminConformanceRunOptions/Result`；
- `runAdminConformanceKit`与`runAdminConformanceScriptedSelfTest`。

required driver exact为：

```ts
export interface AdminConformanceFrozenUseDriver<
  K extends string,
  Definition,
  Callback = never,
> {
  readBundle(input: ReadFrozenBundleInput): Promise<
    FrozenResourceReceipt<K, Definition>
  >;
  resolveForUse(input: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: AdminFreezeDigest;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    resourceRef: ExactRef<K>;
    capabilityContextDigest: AdminFreezeDigest;
  }>): Promise<FrozenResourceUseLease<K, Definition, Callback>>;
}
```

`AdminConformanceAdapter`字段顺序/闭集为`implementationKind,descriptor,fixture,service,frozenUse,attachments?,inspectDurableState`。`frozenUse`在attachment absence时仍必填；它只负责read/use，freeze仍唯一经过`service.freeze`。adapter不得额外暴露`owner,store,repository,codec,clock,referenceTruth,ledger,bundleRow,policyEvaluator,dispatchFence,runtimeIdentity`或任意writer/setup callback。

`AdminConformanceDurableProjection`除live/tombstone/receipt/bundle digest arrays外，必须返回以下exact 19-key `callCounts`：

```ts
type AdminConformanceCallCounts = Readonly<{
  serviceCreate: number; serviceUpdate: number; serviceDelete: number;
  serviceGet: number; serviceList: number; serviceFreeze: number;
  frozenReadBundle: number; frozenResolveForUse: number;
  storeGet: number; storeList: number; storeCommit: number;
  clockNow: number; mutationPrepare: number;
  referenceInspect: number; referenceCommit: number;
  attachmentAttach: number; attachmentResolve: number; attachmentDetach: number;
  callbackExecute: number;
}>;
```

每项是`0..Number.MAX_SAFE_INTEGER` integer。counter只读观察既有service/Store/Clock/reference/registry/callback边界，不能reset、inject fault、返回handle或成为第二state machine。runner只比较checkpoint之间的delta；`inspectDurableState`自身不计入任何counter。

production runner只接受`implementationKind="production_adapter"` factory，返回`domainMatrixEligible=true`；scripted入口只接受`scripted_test_double`，返回false。不得用一个`boolean isMock`、optional flag、cast、overload fallback或同一个result shape模糊资格。

Import owner固定：

- Admin types只从accepted `../kernel/admin/{commands,errors,snapshot,mutation-service,queries,delete-policy,stored-record,freeze-service,attachment-registry}.js`逐文件type-import；AdminError factory只从`../kernel/admin/errors.js`；禁止`../kernel/admin/public.js`或barrel；
- 唯一同步SHA只从`../kernel/sha256.js`；不得使用`node:crypto`、WebCrypto或复制SHA；
- `ExactRef`只从`../kernel/identity.js` type-import；`StablePage`/RuntimeHostError types按actual accepted owner分别从Host contract/kernel runtime-error type-import，runner不import Host implementation或compatibility error re-export；
- 不import任何domain registration/repository/service file、ACT-008/009/010 future output、package root/testing entrypoint或`cursor.ts`；
- test-only Node crypto只可在`conformance-kit.test.ts`独立验证literal digest，不进入两个production testing files。

### 4.2 Registration descriptor closed rules

descriptor必须plain closed exact object；所有property是own enumerable data property，无extra/symbol/accessor/inherited/class/proxy/coercion。固定规则：

1. `suiteVersion="1"`、`evidenceScope="typed_adapter_contract_and_behavior"`；kind沿用WO-001规则。
2. definition/filter/summary schema token均1～64 UTF-8 bytes、regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$`；registrationVersion为`1..2147483647` integer。
3. capabilities只按`create,update,delete,get,list,freeze,attachment`固定相对顺序、无重复；create/update/get/list/freeze必有。
4. `deleteCapability="enabled"` iff exact含一次delete；disabled iff无delete。policy仍registration-fixed，runner不能选择。
5. attachment仅在每次production adapter返回`attachments`且它就是该Runtime composition唯一WO-006 registry时存在；capability与field presence必须双向一致。
6. stable sort exact `readonly ["id","revision"]`。
7. excludedHostClaims必须是Contract七项exact tuple、exact顺序；缺失、extra、rename、标pass都不是兼容变化。
8. factory descriptor、adapter descriptor与每个fixture scenario的kind/schema必须byte-equivalent。任何drift在service/attachment/inspect调用前`CONFORMANCE_SETUP_INVALID`。

descriptor与返回copy全部detached/deep-frozen。runner不能修改domain factory object来“修正”capability。

### 4.3 Factory input、namespace与typed fixture

`AdminConformanceFactoryInput`字段恰好`suiteVersion,scenarioId,scenarioSeed,ownerLane,lifecycle,faultPoint`。scenario seed是exact lowercase SHA；factory不得接收raw owner/runtime ID/Store/Clock/policy/cursor/callback override。

- `ownerLane="primary|foreign"`只表示让domain factory用真实Runtime composition创建两个隔离namespace；同lane/seed的restart仍是same durable owner，但必须取得new Host-minted runtime instance ID与empty process attachment registry。
- `lifecycle="fresh"`创建该scenario的isolated empty namespace；`restart_same_namespace`只用于同seed/lane已有fresh adapter之后，不能reset、copy或seed resource rows。
- faultPoint只允许本Contract五值；factory在existing Port boundary注入response loss，不改变production reducer/receipt。runner不自己捕获Store写入或实现fault repository。

factory call schedule是closed事实，runner不得按失败动态加call或换seed：

| Scenario | Exact factory calls |
|---|---|
| happy / validation / copy / concurrency / tombstone | `primary,fresh,none`各一次 |
| owner isolation | `primary,fresh,none`后`foreign,fresh,none` |
| idempotency/crash | `primary,fresh,none`；对四个non-none fault各调用`primary,fresh,<fault>`后`primary,restart_same_namespace,<same fault>` |
| query | `primary,fresh,none`后`primary,restart_same_namespace,none` |
| frozen resolution | `primary,fresh,none`；`freeze-after-bundle-commit`再调用fresh+restart同pair |
| attachment lifecycle | `primary,fresh,none`后`primary,restart_same_namespace,none` |

`frozen-resolution`的`primary,fresh,none` composition必须在其既有deterministic test AtomicStore/Clock boundary为同一exact freeze input提供一次two-caller overlap：两次bundle-first get都先观察absent、两个candidate都完成two-pass/Clock并到达bundle commit，Clock readings使candidate bundle value与Store input fingerprint不同。这个协调留在domain-owned test composition内；runner只发`Promise.all` typed service calls并观察返回/counter/durable digest，不取得Store handle或复制WO-005 helper。candidate literal business/value/Store fingerprint关系仍由WO-005 direct fixture/test证明，ACT-007不把内部helper证明冒充generic adapter claim。

每次adapter必须返回Contract中的closed typed fixture。root own keys恰好按声明为`fixtureVersion,scenarioId,scenarioSeed,fixtureDigest,resourceIds,definitions,patches,filters,expectedSummaries,idempotencyKeys,frozenScope,capabilityContextDigest,alternateCapabilityContextDigest,expectedErrors,attachment`：

- `definitions`恰好`initial,updated,alternate,disabled`；`patches`恰好`update,conflicting,disable`；`filters`恰好`all,none,primary`；summary恰好`initial,updated,secondary`；key恰好`createPrimary,createSecondary,updatePrimary,deletePrimary,freezePrimary`。
- `frozenScope`只允许`{sessionRef}`或`{sessionRef,operationRef}`，两者都是exact ref；alternate capability digest必须valid且与primary不同。
- `expectedErrors` case ID闭集为`create-existing,get-absent,update-absent,update-stale,delete-absent,delete-stale,get-tombstoned,delete-tombstoned,delete-in-use,delete-disabled,query-invalid,cursor-invalid,freeze-stale,freeze-fingerprint,freeze-disabled,freeze-conflict,use-disabled,use-revoked,use-denied,attachment-missing,attachment-mismatch,attachment-duplicate`。只列该descriptor/factory能经标准surface产生的applicable case，按此固定顺序且不重复；每row只有`caseId,code`。
- delete-in-use只有domain factory能通过其**既有application setup**构造active relation时才列；kit不获得setup/reference Port，result仍保留`cross_record_reference_tombstone_atomicity` exclusion。delete-disabled只允许descriptor fixed disabled；runner不得临时改capability。
- fixture是typed invocation data，不是repository state。除上项已有domain setup外，factory不得预写目标resource、terminal ledger、cursor、bundle、attachment slot或projection来跳过service。
- callback A/B只验证process identity；runner不读取function metadata、不调用、不clone、不freeze、不hash。attachment缺省必须exact `null`。

fixture outer/nested metadata必须detached/deep-frozen（callback本身例外），scenarioId/seed exact匹配input。`fixtureDigest`必须是lowercase SHA并由domain既有canonical codecs + fixed safe labels产生；不得hash callback、owner/runtime identity、Clock、cursor text、path或raw enumeration。same factory/descriptor/scenario seed的fresh fixture digest必须稳定；focused test至少双建一次证明。unsafe/cyclic/accessor/Proxy、schema drift或digest drift为`CONFORMANCE_SETUP_INVALID`，该adapter service/frozenUse/attachment/inspect调用0。

### 4.4 Seed、observation与evidence digest

run options必须closed exact `{suiteVersion:"1",seed}`；seed是1～128 UTF-8 bytes safe ASCII，regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$`，不trim/normalize。scenario按Contract union声明顺序执行，不能由object enumeration或factory重排。

`FRAME(bytes)`为4-byte unsigned big-endian byte length+exact bytes；所有SHA只调用accepted helper。runner内部observation union闭集为：

```ts
type AdminConformanceObservation =
  | Readonly<{ tag: "assertion"; caseId: string; value: true }>
  | Readonly<{ tag: "ref"; caseId: string; ref: ExactRef<string> }>
  | Readonly<{ tag: "digest"; caseId: string; digest: `sha256:${string}` }>
  | Readonly<{ tag: "error"; caseId: string; code: AdminError["code"];
      retry: AdminError["retry"]; recovery: AdminError["recovery"] }>
  | Readonly<{ tag: "calls"; caseId: string; count: number }>
  | Readonly<{ tag: "projection"; caseId: string; digest: `sha256:${string}` }>;
```

`caseId`是对应scenario在第4.6节列出的safe lower-kebab label，1～96 UTF-8 bytes；count是nonnegative safe integer。observation按scenario oracle固定顺序出现，不能按异步completion、object enumeration或digest排序。exact bytes为prefix + fixed tag order，不序列化arbitrary object：

```text
observationBytes = UTF8("prologue-admin-conformance-observation-v1\0")
  || FRAME(UTF8(tag))
  || FRAME(UTF8(caseId))
  || FRAME(tag-specific payload)

assertion payload = UTF8("true")
ref payload       = canonicalExactRefBytes(ref, ref.kind)
digest/projection = UTF8(digest)
error payload     = FRAME(UTF8(code)) || FRAME(UTF8(retry)) || FRAME(UTF8(recovery))
calls payload     = UTF8(base10Count)
```

所有success/error/receipt关系都先由typed oracle断言，再记录bounded observation；definition、summary、Clock或attachment runtime receipt中不稳定/私有的原文不得进入observation。canonical encode连续两次必须byte-identical。

```text
scenarioSeed = SHA256(
  UTF8("prologue-admin-conformance-scenario-v1\0")
  || FRAME(UTF8(rootSeed))
  || FRAME(UTF8(scenarioId))
)

scenarioOutcomeDigest = SHA256(
  UTF8("prologue-admin-conformance-outcome-v1\0")
  || FRAME(UTF8(scenarioId))
  || FRAME(UTF8(scenarioSeed))
  || FRAME(UTF8(fixtureDigest))
  || FRAME(observationBytes[0]) ... FRAME(observationBytes[n-1])
)

evidenceDigest = SHA256(
  UTF8("prologue-admin-conformance-evidence-v1\0")
  || FRAME(UTF8("1"))
  || FRAME(descriptorBytes)
  || FRAME(UTF8(rootSeed))
  || FRAME(UTF8(evidenceKind))
  || FRAME(UTF8(domainMatrixEligible ? "true" : "false"))
  || FRAME(UTF8(scenarioId[0])) || FRAME(UTF8(outcomeDigest[0])) ...
  || FRAME(UTF8(passedContractId[0])) ...
  || FRAME(UTF8(passedBehaviorId[0])) ...
  || FRAME(UTF8(excludedHostClaim[0])) ...
)
```

`descriptorBytes`前缀exact为`UTF8("prologue-admin-conformance-descriptor-v1\0")`，随后依声明顺序FRAME：suiteVersion、evidenceScope、kind、三个schema version、registrationVersion base10、每个capability、deleteCapability、deletePolicy、两个sort fields、七个excluded claim；每个array前先FRAME其base10 cardinality。result/scenario arrays都按Contract fixed order，禁止generic JSON stringify或key sort。

Production passed IDs固定canonical order：有attachment时`CTR-ITEM-06-001..007`；无attachment时`001..005,007`。Behavior有attachment时为`BEH-ITEM-06-001..012`；无attachment时为`001..007,009..012`，并记录attachment absence assertion。`BEH-011`只表示adapter exposed surface无writer handle；repo-wide bypass仍由ACT-009证明。`BEH-012`只表示本次adapter完成production parity，十四领域aggregate仍由ACT-008证明。Scripted result固定`passedContractIds=["CTR-ITEM-06-007"]`、`passedBehaviorIds=[]`。

### 4.5 Fixed runner control order

1. closed-validate run options与factory outer shape；复制/freeze root seed。
2. validate factory descriptor完整性、capability relation和七项exclusions。失败factory call0。
3. 按fixed scenario order派生seed；调用factory创建所需primary/fresh adapter。只有owner scenario创建foreign/fresh；crash/attachment scenario按case创建same seed/lane restart adapter。
4. 在任何service call前validate adapter implementation kind、descriptor、fixture、required `frozenUse`、optional attachment presence relation与`inspectDurableState` callability；production入口见到scripted kind或scripted入口见到production kind为`SECURITY_CLAIM_INVALID`。
5. 只按第4.6节调用typed `service`、`frozenUse`与唯一attachment registry；每个call前后按fixture/oracle记录bounded observation。只在明确checkpoint调用read-only `inspectDurableState`，不得用它写、repair、seed、purge或重建receipt。
6. accepted Admin error必须是WO-001 frozen exact Error shape/policy；accepted RuntimeHostError必须是kernel owner的frozen exact shape/policy。raw/伪造`{code}`、subclass、extra/accessor/Proxy、wrong retry/recovery一律`CONTRACT_MISMATCH`；runner不包装expected Host error成AdminError，也不把raw cause带入kit error。
7. 每个call返回后先验证closed type、exact ref/revision/digest/call relation，再copy/freeze并记录observation。任何failure都不得把已观察的partial数组返回或保存在module-global。
8. 单scenario全部assertion通过后才计算outcome digest；失败立即抛稳定kit error，不计算该scenario success、不继续其他seed制造pass。
9. 全部applicable scenario通过后计算一次evidence digest并返回detached/deep-frozen result。ACT-007不写domain matrix、文件、cache或artifact。

### 4.6 十类scenario exact oracle

| Scenario | Fixed case labels / production calls | 必须通过的oracle |
|---|---|---|
| `happy-crud` | `create-primary,create-secondary,get-primary,list-all,list-primary,update-primary,delete-primary,get-tombstone` | create refs revision1；update exact revision2；delete tombstone revision3；get/list summary order与allowlist exact；receipt policy/refs/digests frozen；same-owner final get=`RESOURCE_TOMBSTONED` |
| `validation-error-parity` | `outer-extra,outer-accessor,outer-proxy,create-existing,get-absent,update-absent,update-stale,delete-absent,delete-stale,same-key-drift`，再按fixture `expectedErrors` fixed order补applicable case | invalid outer input在adapter effect0；fixture列出的code/message/retry/recovery exact且只在对应operation出现；未列的optional business error不伪造pass；foreign/current/raw cause不泄漏 |
| `copy-freeze-immutability` | `mutate-definition,mutate-patch,mutate-filter,mutate-ref,mutate-descriptor,mutate-snapshot,mutate-page,mutate-receipt,mutate-error,mutate-bundle,mutate-use-lease` | caller后改不影响facts；所有data metadata recursive frozen/no alias；non-empty bytes只要求detached；callback未被runner/registry freeze、inspect、hash或invoke；private marker不进error/evidence |
| `owner-isolation` | primary `create`后foreign `get,update,delete`同safe exact ref；两次bounded projection | foreign三调用同形`RESOURCE_NOT_FOUND`且无currentRevision/owner；foreign live/tombstone/receipt/bundle arrays全空；factory input无raw authority，runner无owner index |
| `idempotency-crash-replay` | `same-create,different-create,a-b-a`；mutation三fault与freeze fault均按4.3 fresh/restart pair | same replay byte-equivalent；different conflict在resource/Clock/guard前；prepared只重放exact phase；terminal只读；freeze commit loss bundle-first；projection无额外resource revision/receipt/bundle |
| `mutation-concurrency` | `update-a,update-b`以`Promise.all`同exact expected revision、different key；完成顺序不决定expected数组顺序 | exactly one success/one`REVISION_CONFLICT`；winner为revision2，projection只有winner；both success、both error、revision3或last-write-wins均fail；runner无mutex/queue |
| `tombstone-policy` | fixed descriptor capability/policy；`delete-exact,delete-replay,delete-new-key,get-previous,get-tombstone,get-other,use-after-delete`；仅若fixture声明`delete-in-use`才观察既有domain setup | disabled只得`DELETE_NOT_ALLOWED`；enabled只执行registration policy；minimal tombstone不含body；preserve/revoke/deny的use结果来自required frozenUse；active reference/no-active eligibility与transaction Host claim不由kit扩大 |
| `query-window-cursor` | create至少三rows使domain display field与ID顺序相反；`list-all,list-none,list-primary,sparse,empty,changed-query,replay,tamper,restart` | 每次service list只产生one raw-page observable；summary保持Host order；sparse/empty保留cursor；changed/replay/tamper/restart映射`CURSOR_INVALID`；runner不解析/签名/cache token，Host密码学仍excluded |
| `frozen-resolution` | `same-command-race-a,same-command-race-b,read-bundle,replay,same-key-drift,stale,fingerprint,disabled,live-newer,context-drift,delete-then-use,response-loss,explicit-retry`；前两次`service.freeze`以`Promise.all`提交同一exact input，其余调用链只为`service.freeze → frozenUse.readBundle/resolveForUse` | two-caller candidate即使bundle/Store fingerprint不同也都返回同一durable winner：令`n=resources.length`，race checkpoint exact delta为`serviceFreeze=2,storeGet=4*n+3,storeCommit=2,clockNow=2`且仅一bundle digest；readBundle返回原byte-equivalent receipt且current/Clock/binding/attachment call0；live newer仍old snapshot；disabled=`RESOURCE_DISABLED`；context drift=`RESOLUTION_DENIED`且current call0；preserve ready、revoke=`RESOURCE_REVOKED`、deny=`RESOLUTION_DENIED`；after-commit response loss当次保持Runtime error，delta exact为`serviceFreeze=1,storeGet=1+2*n,storeCommit=1,clockNow=1`，不得自动winner read/second commit；restart后的explicit same-input retry只`serviceFreeze=1,storeGet=1`并返回winner，resource/Clock/binding/commit全0；无Policy/dispatch/helper-internal claim |
| `attachment-lifecycle-restart` | attachment capability时`attach,retry,duplicate,version-drift,fingerprint-drift,lease-a,lease-b,resolve-detach,detach-resolve,aba,restart-missing,reattach` | 只调用adapter唯一registry；same retry原receipt、duplicate/mismatch不替换；leases绑定same callback/current receipt且digest不同；detach顺序与ABA exact；restart missing、reattach new receipt；callback never executed/persisted |

Descriptor无attachment capability时最后scenario只执行`attachment-absent`：`fixture.attachment===null`、adapter无`attachments`、frozen entry无descriptor/use lease attachment；结果不pass CTR-006/BEH-008。Delete disabled只在descriptor真实fixed disabled时验证；当前十四kind enabled，production runner不临时改descriptor来覆盖disabled。

### 4.7 Scripted test double的唯一允许形态

`admin-fixtures.ts`只可额外导出以下testing helper；不得把它加入package entrypoint（ACT-010才拥有testing export）：

```ts
export type AdminConformanceScriptOutcome<T> =
  | Readonly<{ outcome: "return"; value: T }>
  | Readonly<{ outcome: "throw"; error: AdminError | RuntimeHostError }>;

export type AdminConformanceScriptStep<
  K extends string, Definition, Patch, Filter, Summary, Callback,
> =
  | Readonly<{ method: "create"; expectedInput: AdminCreateInput<K, Definition>;
      result: AdminConformanceScriptOutcome<AdminMutationReceipt<K, Definition>> }>
  | Readonly<{ method: "update"; expectedInput: AdminUpdateInput<K, Patch>;
      result: AdminConformanceScriptOutcome<AdminMutationReceipt<K, Definition>> }>
  | Readonly<{ method: "delete"; expectedInput: AdminDeleteInput<K>;
      result: AdminConformanceScriptOutcome<AdminDeleteReceipt<K>> }>
  | Readonly<{ method: "get"; expectedInput: ExactRef<K>;
      result: AdminConformanceScriptOutcome<AdminSnapshot<K, Definition>> }>
  | Readonly<{ method: "list"; expectedInput: AdminListInput<Filter>;
      result: AdminConformanceScriptOutcome<StablePage<Summary>> }>
  | Readonly<{ method: "freeze"; expectedInput: FreezeExactInput<K>;
      result: AdminConformanceScriptOutcome<FrozenResourceReceipt<K, Definition>> }>
  | Readonly<{ method: "readBundle"; expectedInput: ReadFrozenBundleInput;
      result: AdminConformanceScriptOutcome<FrozenResourceReceipt<K, Definition>> }>
  | Readonly<{ method: "resolveForUse"; expectedInput: Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: AdminFreezeDigest;
      sessionRef: ExactRef<"session">;
      operationRef?: ExactRef<"operation">;
      resourceRef: ExactRef<K>;
      capabilityContextDigest: AdminFreezeDigest;
    }>; result: AdminConformanceScriptOutcome<
      FrozenResourceUseLease<K, Definition, Callback>
    > }>
  | Readonly<{ method: "attach"; expectedInput: AttachmentInput<K, Callback>;
      result: AdminConformanceScriptOutcome<AttachmentReceipt<K>> }>
  | Readonly<{ method: "resolveAttachment"; expectedInput: Readonly<{
      descriptor: ExecutableAttachmentDescriptor<K>;
    }>; result: AdminConformanceScriptOutcome<AttachmentUseLease<K, Callback>> }>
  | Readonly<{ method: "detach"; expectedInput: Readonly<{
      descriptor: ExecutableAttachmentDescriptor<K>;
      expectedAttachmentReceiptDigest: `sha256:${string}`;
    }>; result: AdminConformanceScriptOutcome<null> }>
  | Readonly<{ method: "inspect"; expectedInput: null;
      result: AdminConformanceScriptOutcome<AdminConformanceDurableProjection<K>> }>;

export interface AdminConformanceScript<
  K extends string, Definition, Patch, Filter, Summary, Callback,
> {
  readonly descriptor: AdminConformanceDescriptor<K>;
  readonly adapters: readonly Readonly<{
    factoryInput: AdminConformanceFactoryInput;
    fixture: AdminConformanceScenarioFixture<
      K, Definition, Patch, Filter, Summary, Callback
    >;
    steps: readonly AdminConformanceScriptStep<
      K, Definition, Patch, Filter, Summary, Callback
    >[];
  }>[];
}

export function createScriptedAdminConformanceFactory<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
>(
  script: AdminConformanceScript<
    K, Definition, Patch, Filter, Summary, Callback
  >,
): AdminConformanceScriptedAdapterFactory<
  K, Definition, Patch, Filter, Summary, Callback
>;
```

factory固定`implementationKind="scripted_test_double"`。script outer/nested closed、detached/frozen；adapters按第4.3节exact factory input顺序排列且一一消费。每个adapter只有一个private numeric `nextStep` index和一个frozen steps array；method只按closed safe-tree/ref/bytes规则比较actual input与next `expectedInput`（callback只用`Object.is`）、返回/抛预写typed result并`+1`。comparison不得调用domain codec、getter、callback、toJSON或iterator。unexpected/missing/extra call用唯一AdminError factory产生`CONTRACT_MISMATCH`。

禁止script根据resource current state计算revision、CAS、query filter、tombstone policy、bundle或lease；禁止Map、repository、Store、Clock、cursor generator、callback slot、restart copy、fault reducer或second result cache。它可携带两个opaque callbacks作为预写return值，但不能执行、inspect、clone或freeze callback。correct self-test固定不可进入matrix；wrong receipt/error/call count/exclusion必须被runner拒绝；把scripted factory/result cast成production在runtime固定`SECURITY_CLAIM_INVALID`。

### 4.8 Error、取消、并发、crash与redaction

| 触发 | Kit stable error | Effect |
|---|---|---|
| malformed options/factory/descriptor/fixture、capability/schema/seed mismatch | `CONFORMANCE_SETUP_INVALID / never / fix_input` | 对应scenario service 0；无partial result |
| adapter receipt/error/state/copy/freeze/call-count/fixture determinism违约 | `CONTRACT_MISMATCH / never / contract_review` | 停止run；不更新matrix或伪造pass |
| scripted冒充production、host exclusion缺失/扩张/标pass、result资格伪造 | `SECURITY_CLAIM_INVALID / never / contract_review` | factory/service尽可能前置0；无evidence |

outer caller在run前取消就不调用runner。runner不新增Signal/timeout API；开始后的adapter call可能有durable outcome，kit不伪造rollback。crash/response-loss只通过production factory fault point和same seed/lane restart观察accepted owner的事实；scripted trace只测试runner分支。`freeze-after-bundle-commit`的first call必须保留被测RuntimeHost error，runner不得在同一次调用内自己重读winner、再次调用service或改记success；只有表中下一次explicit restart invocation才观察bundle-first winner。任一outcome unknown保持被测RuntimeHost error，kit不猜success。

error/result/log只含safe kind、root seed/scenario digest、scenario ID、CTR/BEH ID、stable code/policy、call count与digest。definition/patch/filter/summary/cursor、owner/runtime ID、callback/function text、Clock、Store bytes、secret/body/auth metadata、raw cause/stack/path一律不进入。

## 5. Contract

### CTR-ITEM-06-007

- **Surface：** `runAdminConformanceKit`、`runAdminConformanceScriptedSelfTest`、required `AdminConformanceFrozenUseDriver`以及Contract定义的typed descriptor/factory/input/fixture/projection/result；仅testing source，非App generic CRUD。
- **输入 / 输出：** production factory + safe root seed → fixed ten-scenario typed adapter run → frozen production result；scripted factory → runner self-test result，永不domain eligible。
- **稳定错误：** `CONFORMANCE_SETUP_INVALID`、`CONTRACT_MISMATCH`、`SECURITY_CLAIM_INVALID`；被测Admin/RuntimeHost errors只作为exact oracle并保留原owner。
- **Mock / 消费方：** ordered scripted double只消费预写typed trace；production factory由14个领域提供并接ACT-008/CI。Memory/scripted不证明七项Host claims。
- **版本：** suite major1；新增向后兼容scenario为minor，但factory input、descriptor字段/顺序、seed/evidence preimage、result资格或Host exclusion集合变化为breaking/security review。

### CTR-ITEM-06-001～006

- kit只经`TypedAdminService`、required `AdminConformanceFrozenUseDriver`和optional唯一`ExecutableAttachmentRegistry`观察accepted contract；不import内部repository/Port或复制算法。
- Production result按capability列出applicable CTR。缺optional attachment只做negative absence，不标CTR-006 pass。
- CTR-005 Contract signature及actual WO-005 source/validation均已accepted，页首原唯一execution blocker已经关闭。若actual export未来漂移，回到owner review，不在本WO补shim。

### BEH-ITEM-06-001～012

- 十scenario分别覆盖happy、validation、cancel/response-loss边界、idempotency、crash、concurrency、frozen delete/use、attachment restart、cursor consistency、redaction、exposed single owner与Mock/domain parity。
- `BEH-011`的repo-wide bypass由ACT-009补充；`BEH-012`的14-domain aggregate由ACT-008完成。ACT-007 result不能单独关闭Item exit gate。

## 6. 行为与边界

| 类别 | 场景 | 固定结果 |
|---|---|---|
| Happy | production factory fixed seed完成全部applicable scenario | one frozen result；scenario/CTR/BEH/exclusion canonical order；evidence digest exact |
| Setup failure | descriptor/fixture/input不closed或不一致 | first service call前setup error；无partial evidence |
| Contract mismatch | wrong receipt/error/revision/call count/freeze/copy | immediate safe failure；不继续换seed或降级assertion |
| Owner | primary/foreign同ID/ref | foreign同形not-found、零写；runner没有owner override/index |
| Concurrency | two updates或same-key callers | production owner裁决exact winner/replay；runner不加mutex/queue |
| Crash/restart | fault point + restart same namespace | 只观察accepted durable/process truth；callback不恢复；script不冒充durability |
| Cancel/timeout | outer停止等待 | 不猜adapter outcome、不rollback；无kit state可恢复 |
| Security | private marker/claim expansion | evidence/error/log无marker；claim expansion稳定security error |
| Scripted | correct/wrong ordered trace | correct只self-test；wrong fail；永不domain matrix eligible |

### 允许修改（恰好三个文件）

- `packages/sdk/src/testing/admin-conformance.ts` (`create_or_modify`)
- `packages/sdk/src/testing/admin-fixtures.ts` (`create_or_modify`)
- `packages/sdk/test/item-06/conformance-kit.test.ts` (`create_or_modify`)

### 禁止修改 / 越界

- 所有WO-001～006 predecessor source/test/fixture，尤其`packages/sdk/src/kernel/admin/**`与`packages/sdk/test/fixtures/item-06/**`；缺export或semantic时回到对应WO owner，不偷改。
- `packages/sdk/src/testing/**`除上述两个exact文件外的全部路径；禁止借barrel/邻接helper创建第四文件。
- `packages/sdk/src/kernel/admin/public.ts`、`packages/sdk/src/testing/item-06.ts`、package.json/lockfile、API report；这些归ACT-010。
- ACT-008 matrix、ACT-009 write-owner script/test、任何domain registration/repository/service、ITEM-02/04/10/12/Rust/Tauri/Host文件。
- Item README/plan/contract/behavior、roadmap、产品文档、artifact/evidence目录；这些仅本次设计阶段同步，执行阶段不得改。
- 任何JSON fixture、spec/progress/decision/evidence/artifact/result/checksum/full-tree snapshot；第二SHA/AdminError/identity/type/policy table；generic `Record<string, unknown>`/`any`/double-cast bag；repository/Store/Clock/Map/mutex/cursor/bundle/attachment/callback/lease state owner；Date/random/environment/path；callback serialization/invocation。

## 7. 验收

### 7.1 Closed TypeScript fixture（不新增JSON）

`admin-fixtures.ts`必须定义并冻结一个test-owned `AdminConformanceOracleV1` literal；production runner只能消费其exported fixed scenario/case IDs与script builder，不能从candidate outcome动态生成expected。root own keys恰好`schemaVersion,suiteVersion,scenarioOrder,factoryCallSchedule,seedVectors,resultShapes,caseIds,mutants`：

```ts
interface AdminConformanceOracleV1 {
  readonly schemaVersion: 1;
  readonly suiteVersion: "1";
  readonly scenarioOrder: readonly AdminConformanceScenarioId[];
  readonly factoryCallSchedule: readonly Readonly<{
    scenarioId: AdminConformanceScenarioId;
    calls: readonly AdminConformanceFactoryInput[];
  }>[];
  readonly seedVectors: readonly Readonly<{
    rootSeed: string;
    scenarioId: AdminConformanceScenarioId;
    scenarioSeed: `sha256:${string}`;
  }>[];
  readonly resultShapes: Readonly<{
    productionWithAttachment: Readonly<{
      contractIds: readonly string[];
      behaviorIds: readonly string[];
      excludedHostClaims: AdminConformanceExcludedHostClaims;
    }>;
    productionWithoutAttachment: Readonly<{
      contractIds: readonly string[];
      behaviorIds: readonly string[];
      excludedHostClaims: AdminConformanceExcludedHostClaims;
    }>;
    scripted: Readonly<{
      contractIds: readonly ["CTR-ITEM-06-007"];
      behaviorIds: readonly [];
      excludedHostClaims: AdminConformanceExcludedHostClaims;
    }>;
  }>;
  readonly caseIds: readonly string[];
  readonly mutants: readonly string[];
}
```

Exact cardinality：scenarioOrder `10`；factory schedule rows `10`且calls逐字按§4.3；seedVectors `20`（两个root seed × 十scenario）且SHA literal；caseIds恰好`CASE-01`～`CASE-21`；mutants恰好下节`M01`～`M20`。所有arrays固定顺序、无duplicate、recursive frozen。`scenarioSeed/evidenceDigest`至少各有两个test-only `node:crypto` literal vector；Node crypto只在test复算expected，两个production files仍只用kernel SHA。无update mode、snapshot serializer、JSON输出或自动回填。

synthetic typed fixture固定kind=`synthetic-resource`、definition/filter/summary schema=`1`、registrationVersion=`1`、sort=`["id","revision"]`、safe resource IDs、session/operation refs、primary/alternate capability digests和callback labels A/B；它只用于runner self-test与test-local core-backed production factory，不是十四domain registration或ACT-008 row。test-local production factory必须真实组合accepted WO-001～006 service/Port seams；可用deterministic test AtomicStore/Clock/fault wrapper，但不得被写进`admin-fixtures.ts`、不得进入domain matrix，也不声称七项Host evidence。

### 7.2 Focused cases

| Case | 触发 | 必须观察到 |
|---|---|---|
| `CASE-01 descriptor` | valid production descriptor | deep-frozen copy；capability/delete/sort/schema/exclusion exact；factory尚未调用 |
| `CASE-02 descriptor invalid` | duplicate/out-of-order capability、delete mismatch、schema/version/sort/extra/accessor/proxy | `CONFORMANCE_SETUP_INVALID`；factory/service0 |
| `CASE-03 host claims` | 删除/改名/extra exclusion或标pass | `SECURITY_CLAIM_INVALID`；无result |
| `CASE-04 seed vectors` | 同/异root seed与十scenario IDs | literal scenario SHA exact；fixed order；同值稳定、任一输入变化改变；无random/Date |
| `CASE-05 factory input` | runner按closed schedule请求fresh primary/foreign/restart和fault point | 每次input与oracle exact；无owner/runtime/Store/policy override；缺失/extra/错误lifecycle/fault拒绝 |
| `CASE-06 fixture` | typed fixture repeated same seed、frozen scope/context、callback markers | digest/typed facts稳定且metadata frozen；alternate context不同；callback不进digest、不freeze/inspect；field/schema/callable drift在service前拒绝 |
| `CASE-07 happy` | test-local core-backed production CRUD + scripted correct trace | 两条runner入口都按fixed calls观察refs/revisions/digests/summaries；production result eligible但不注册，self-test result不可domain eligible |
| `CASE-08 errors` | 每个applicable Admin error与RuntimeHost error；伪`{code}` | exact code/message/retry/recovery被接受；wrong/伪造拒绝；raw cause不泄漏 |
| `CASE-09 copy/freeze` | mutate inputs/outputs与private marker | no alias/deep freeze；callback例外保持opaque；evidence无marker |
| `CASE-10 owner` | primary/foreign trace | foreign not-found无currentRevision/owner且zero write；无第二owner handle |
| `CASE-11 replay/crash` | same/different/A→B→A、四fault points、restart projection | callCounts delta和terminal exact；wrong repeated Clock/prepare/guard/resource read被拒绝 |
| `CASE-12 concurrency` | two update outcomes | exactly one success/one conflict；both-success/both-LWW拒绝 |
| `CASE-13 tombstone` | enabled/disabled synthetic descriptor、三policy scripts | capability/policy唯一oracle、minimal tombstone、same/different replay；script不获production资格 |
| `CASE-14 query` | sparse/empty continuation、changed/replay cursor trace | one raw-page observation、cursor pass-through与error mapping；无第二token/cache |
| `CASE-15 frozen resolution` | `service.freeze → frozenUse.readBundle/resolveForUse` same-command/different-candidate race、replay/stale/disabled/context/policy、after-commit response-loss + explicit retry trace | two callers同一winner且race delta exact；readBundle current/Clock/binding/attachment delta0；old exact snapshot、不silent latest、error precedence exact；response-loss当次Runtime error/no auto winner read/no second commit，restart retry仅bundle-first get；Store/bundle-row或旧candidate driver不能编译通过 |
| `CASE-16 attachment` | attach/retry/duplicate/mismatch/lease/detach/restart trace | 唯一registry call sequence；callback identity保持；script无Map/state owner |
| `CASE-17 optional absence` | descriptor无attachment | fixture null/adapter field absent；CTR-006/BEH-008不标pass；不创建stub registry |
| `CASE-18 wrong trace` | wrong call order/value/error/digest/extra call | `CONTRACT_MISMATCH`、无partial result |
| `CASE-19 scripted spoof` | cast scripted factory/result为production | runtime `SECURITY_CLAIM_INVALID`；ACT-008无法消费 |
| `CASE-20 evidence` | production with/without attachment及correct scripted各run两次 | literal scenario/evidence digests exact、result recursive frozen/no alias、passed IDs与oracle exact；scripted只pass CTR-007/zero BEH |
| `CASE-21 source scan` | AST扫描两个production testing files + case/mutant coverage | 无domain/Host implementation/barrel import、Store/Map/mutex/cursor signer/repository/bundle/attachment state、Node crypto/Date/random/callback invocation、unknown bag；21/21 cases、20/20 mutants真实执行 |

### 7.3 Mutation oracle（exact 20/20）

focused test必须对以下named local mutant逐一运行，并证明至少一个明确assertion失败；mutant只是test内替换一个已验证step/result/encoder输出的pure function，不修改production文件、不写snapshot/result。只做source grep、声明unused mutant、让candidate生成expected或`expect.anything()`不算kill：

1. `M01_PRODUCTION_SCRIPTED_DISCRIMINANT_COLLAPSED`
2. `M02_HOST_EXCLUSION_MISSING_OR_REORDERED`
3. `M03_CAPABILITY_DUPLICATE_OR_OUT_OF_ORDER`
4. `M04_DELETE_CAPABILITY_RELATION_IGNORED`
5. `M05_FACTORY_INPUT_RAW_AUTHORITY_ADDED`
6. `M06_SCENARIO_ORDER_OR_SEED_FRAME_DRIFT`
7. `M07_FIXTURE_CALLBACK_HASHED_OR_FROZEN`
8. `M08_ERROR_DUCK_TYPED_OR_RAW_CAUSE_PASSED`
9. `M09_PARTIAL_RESULT_RETURNED_AFTER_FAILURE`
10. `M10_SCRIPTED_DOUBLE_MAP_OR_STATE_REDUCER`
11. `M11_RUNNER_DIRECT_STORE_OR_REPOSITORY_ACCESS`
12. `M12_OWNER_NOT_FOUND_LEAKS_CURRENT_REVISION`
13. `M13_REPLAY_OR_RESPONSE_LOSS_REPEATS_CLOCK_PREPARE_GUARD_READ_OR_COMMIT`
14. `M14_CONCURRENCY_BOTH_SUCCESS_OR_LAST_WRITE_WINS`
15. `M15_QUERY_OVERSCAN_OR_CURSOR_CACHE`
16. `M16_FROZEN_USE_DRIVER_BYPASSED_OR_SILENT_LATEST`
17. `M17_ATTACHMENT_SECOND_REGISTRY_OR_CALLBACK_PERSISTENCE`
18. `M18_EVIDENCE_ORDER_OR_REDACTION_DRIFT`
19. `M19_ATTACHMENT_ABSENCE_PASSES_CTR006_BEH008`
20. `M20_DATE_RANDOM_OR_FAILURE_SEED_SUBSTITUTION`

score必须exact `20/20`；oracle cardinality、ID顺序、每个mutant执行计数和kill count都由CASE-21先验。失败不得删除mutant、改为宽松关系或扩大Host claim。

### 7.4 必跑direct gates

全部descriptor的`cwd=/Users/yijunwang/code/prologue`、network off、expected exit`0`；argv逐元素直传，不经shell、Corepack、pnpm/npm/yarn、package script或隐式wrapper，不创建cache/coverage/snapshot/evidence。

#### VAL-ITEM-06-014（focused Vitest，timeout 180s）

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-06/conformance-kit.test.ts"]
```

#### VAL-ITEM-06-015（ES2024 / NodeNext complete strict exact three-file surface，timeout 120s）

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/testing/admin-conformance.ts","packages/sdk/src/testing/admin-fixtures.ts","packages/sdk/test/item-06/conformance-kit.test.ts"]
```

#### Source/import/state boundary（timeout 30s）

```json
["node","--input-type=module","--eval","import fs from'node:fs';import ts from'./node_modules/typescript/lib/typescript.js';const ps=['packages/sdk/src/testing/admin-conformance.ts','packages/sdk/src/testing/admin-fixtures.ts'];for(const p of ps){const s=fs.readFileSync(p,'utf8');const sf=ts.createSourceFile(p,s,ts.ScriptTarget.ES2024,true,ts.ScriptKind.TS);if(sf.parseDiagnostics.length)throw new Error('PARSE:'+p);for(const q of ['node:crypto','crypto.subtle','Date.now','Math.random','process.env','new Map','new WeakMap','new Set','new WeakSet','fetch(','WebSocket','Record<string, unknown>'])if(s.includes(q))throw new Error('DENY:'+p+':'+q);for(const st of sf.statements)if(ts.isImportDeclaration(st)){const v=String(st.moduleSpecifier.text);if(v.includes('/storage/')||v.includes('/host/tauri')||v.includes('/model/')||v.includes('/policy/')||v.includes('/tool/')||v.includes('/artifact/')||v.includes('/app-data/'))throw new Error('IMPORT:'+p+':'+v)}}"]
```

#### Scoped diff / whitespace（timeout 30s）

```json
["node","--input-type=module","--eval","import fs from'node:fs';import{spawnSync}from'node:child_process';const ps=['packages/sdk/src/testing/admin-conformance.ts','packages/sdk/src/testing/admin-fixtures.ts','packages/sdk/test/item-06/conformance-kit.test.ts'];for(const p of ps){const s=fs.readFileSync(p,'utf8');if(!s.endsWith('\\n'))throw new Error('EOF:'+p);for(const[l,n]of s.split('\\n').map((v,i)=>[v,i+1]))if(/[ \\t]+$/u.test(l))throw new Error('WS:'+p+':'+n)}const r=spawnSync('git',['diff','--check','--',...ps],{stdio:'inherit'});if(r.status!==0)process.exit(r.status??1);"]
```

当前仓库无配置好的lint script/linter；本WO不新增依赖。Item aggregate `VAL-ITEM-06-002`由维护者集成时另跑，但不能替代上述四条direct gates。ACT-008/009/010未完成不阻塞；WO-005 focused/strict accepted是运行这些implementation gates之前唯一状态前置。

### 7.5 Definition of Done

- [x] `DOD-01` 页首唯一execution blocker关闭，WO-001～006全部`done/accepted`；恰好三个allowlist文件修改。
- [x] `DOD-02` production/scripted factory在type和runtime均不可混淆；scripted result固定不具domain matrix资格。
- [x] `DOD-03` descriptor/factory input/fixture/projection closed validation、required frozenUse、十scenario/factory schedule/seed与literal digest vectors exact；无raw authority/Host override。
- [x] `DOD-04` 21/21 cases与20/20 mutants真实通过；success/error/copy-freeze/owner/replay/crash/concurrency/tombstone/query/frozen resolution/attachment全部按accepted Contract闭合；freeze same-command/different-candidate返回winner，after-commit response loss当次不自动重读/重提且explicit retry只bundle-first。
- [x] `DOD-05` kit只调用existing typed service、required frozenUse与optional唯一registry；无第二mutation/query/reference/bundle/attachment/cursor owner；scripted double只有frozen ordered steps + numeric index。
- [x] `DOD-06` 七项Host-only claims在descriptor/result exact excluded；Memory/scripted/production observable test均未冒充Host transaction/security证据。
- [x] `DOD-07` result/evidence recursive frozen、deterministic、redacted；callCounts bounded；无definition/filter/cursor/owner/runtime ID/callback/raw cause/path泄漏或partial pass。
- [x] `DOD-08` focused、strict、source boundary、scoped diff四条direct gates及适用Item aggregate全部exit0；test未删case/mutant、放宽oracle、动态改expected或用cast制造资格。

## 8. 失败与恢复

- WO-005 source blocker已由其三文件source与focused/strict accepted关闭；本WO没有等待或修改跨Item Contract。
- options/descriptor/fixture failure在adapter service前，只有safe kit error，无durable effect。
- scenario进行中失败可能已有真实adapter durable fact；每scenario使用isolated seed namespace，runner不rollback/reset/purge。修复adapter后用新explicit root seed重跑；不能静默换seed覆盖原失败。
- response loss/crash只以same scenario seed/lane和accepted factory restart path恢复；prepared/terminal/frozen truth按各owner对账。scripted trace不能成为恢复证据。
- outer caller在factory/service pending时取消或timeout，runner不猜durable outcome、不继续scenario或返回partial result；该seed namespace保留真实fact供诊断。没有signal/deadline/hidden timeout或automatic retry API。
- runner失败不返回partial `AdminConformanceResult`、不写matrix/cache/artifact。ACT-008只消费完整production result。
- 若实现需要改变public/Port Contract、CTR-005 signature、descriptor/factory/result/preimage、Host exclusions、owner或allowlist，停止并先修订Item设计与本页；不用代码或宽松test反向定义规格。
- rollback只限本WO三个文件，不覆盖用户或并行任务改动。

## 9. 开工顺序

1. 已完成：WO-005三文件通过16/16 focused + strict并由维护者标记`done/accepted`，本页原执行 blocker关闭。
2. 已完成：只读核对WO-001～006 actual exports与本页第2/4/5节一致，本页与Item README已投影为`done`。若WO-005 signature未来漂移，报告exact path/export blocker并回到owner review，不写shim。
3. 先实现descriptor/factory/fixture/projection/seed/observation pure layer，再实现ten-scenario orchestration与result，最后实现ordered scripted double与test-local core-backed production factory。
4. 只修改第6节三个allowlist文件；按第7.4节运行focused、strict、source boundary、scoped diff四条direct gate。失败不删case/mutant、不换seed、不扩大范围或动态修改expected。
5. handoff只报告三个文件、21/21 case、20/20 mutant、四条command结果、production/scripted资格、required frozenUse与七项Host exclusions；不生成JSON/spec/evidence/artifact/checksum/full-tree snapshot。维护者复核后更新执行状态。
