# WO-ITEM-06-007 技术任务书

> 这是本 Work Order 的唯一开工入口。Admin conformance kit 自身的 typed factory、scenario 与 evidence 设计已在本页写清，但它消费的 `CTR-ITEM-06-005` frozen surface 仍未 accepted；在该唯一设计 blocker 关闭前不得写产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-007` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 当前结论与精确 blocker

ACT-007 除 frozen-use driver 外的 Item-local conformance surface已冻结在`contract.md@1.0.0-rc.6`与`behavior.md@1.0.0-rc.6`：production factory和scripted self-test有不同discriminant/result资格，registration descriptor、factory input、十类scenario seed/fixture、result digest和七项Host-only exclusions都不再留给执行者选择。

**仍不可标 `设计状态=ready` 的唯一原因：** 上游`WO-ITEM-06-005`当前仍为`设计状态=incomplete`。其`BLOCK-01/02/04/05/06/07`尚未由source owner accepted，尤其`TypedAdminService.freeze`、frozen bundle、`resolveForUse` driver、capability evaluator、dispatch-fence record guard与focused validation ID仍不是正式source Contract。当前`AdminConformanceAdapter`因此只能冻结`service.freeze`和attachment surface，故意没有声明候选`frozenUse`字段。ACT-007的`frozen-resolution` scenario若现在落代码，只能在旧`FreezeExactInput`和WO-005候选delta之间自行选择，或者用untyped callback绕过，都会导致factory/fixture签名和error oracle漂移。

**最小修订：** 对应owner先按WO-005 blocker表收敛ITEM-06`CTR-ITEM-06-005`、ITEM-04/10 dispatch guard、ITEM-12 capability-use evaluator与Plan focused validation，并把WO-005改为`设计状态=ready`。随后维护者把accepted typed freeze/use interface作为`AdminConformanceAdapter`的一个required read/resolve driver字段加入Item Contract（不能是`unknown` callback或repository handle），并逐项核对本页`FreezeExactInput/FrozenResourceReceipt/resolveForUse` oracle：完全一致则本页改`设计状态=ready`，不新增scenario、owner或文件；有字段漂移只同步本页第4.6/5节和现有Item-local Contract，不能由实现者写shim。

设计 blocker关闭后，**执行状态仍只按真实前置**：`WO-ITEM-06-001 → 002 → 003 → 004 → 006 → 005`全部完成并验收后才可改`ready`。WO-004的production reference transaction与WO-005的真实frozen/dispatch transaction证据必须真实存在；scripted double不能解除它们。ACT-008/009/010不是本任务前置。

## 1. 功能与目标

交付一套可被任何Runtime和任何具体Admin领域复用的typed conformance kit，用同一组deterministic scenarios验证**领域已有production adapter/application service**是否与 ITEM-06 Contract/Behavior parity，而不是由kit实现另一套adapter/repository：

- production registration提供exact descriptor和factory；factory只按scenario坐标组装真实typed service、真实owner隔离与现有registry，不接收raw owner/Host/repository override；
- root seed稳定派生十个scenario seed；domain factory按seed返回typed Definition/Patch/Filter/Summary fixture，kit不接收`Record<string, unknown>`或产品entity；
- 覆盖create/get/list/update/delete success、stable error、copy/deep-freeze/no-alias、foreign owner、shared-ledger replay/crash/concurrency、tombstone policy、one-raw-page query、frozen resolution和attachment lifecycle/restart；
- `admin-fixtures.ts`只提供ordered scripted call double来测试runner本身；它没有repository/state machine，结果永远不可进入domain matrix；
- 每次成功run产生frozen machine result、scenario outcome digests、passed CTR/BEH IDs、exact Host exclusions和evidence digest；任一scenario失败不返回partial pass；
- Mock/Memory/scripted结果只证明observable typed semantics或runner自测，不证明cross-process/Host transaction/security。

用户结果是：十四个领域能用同一套runner发现command/error/revision/delete/query/freeze/attachment语义漂移；CI或ITEM-30只能消费明确标为`production_adapter`且`domainMatrixEligible=true`的结果，不能把“测试double跑绿”当production conformance。

## 2. 必要背景与系统边界

### 2.1 Accepted前置与执行门

| 前置 | Accepted source / validation | 本任务只消费的事实 |
|---|---|---|
| WO-ITEM-06-001 | `errors.ts`、`exact-ref.ts`、`snapshot.ts`；`VAL-ITEM-06-006`及其exact strict tsc | 唯一AdminError factory、ExactRef canonical bytes、copy/deep-freeze与snapshot fingerprint；kit不复制policy或SHA |
| WO-ITEM-06-002 | `commands.ts`、`stored-record.ts`、`mutation-service.ts`；`VAL-ITEM-06-007`及本WO strict tsc | typed create/update、唯一stored-record与shared ledger replay/crash semantics |
| WO-ITEM-06-003 | `queries.ts`；`VAL-ITEM-06-008/009` | exact get、one-raw-page typed list与Host cursor pass-through |
| WO-ITEM-06-004 | `delete-policy.ts`、`tombstone.ts`、`delete-service.ts`；`VAL-ITEM-06-010/011` + production domain transaction evidence | registration-fixed capability/policy、minimal tombstone、existing reference truth owner |
| WO-ITEM-06-006 | `attachment-registry.ts`；`VAL-ITEM-06-012/013` | full descriptor、唯一process-local slot owner、use lease、detach/restart；callback不持久化 |
| WO-ITEM-06-005 | accepted final files与其未来Plan focused validations | exact freeze/resolveForUse、frozen truth、capability proof和dispatch guard；当前是本页唯一design blocker |
| CTR/BEH-ITEM-06-001～012 | Item Contract/Behavior rc.6 | observable typed adapter parity与本页scenario matrix |

执行前逐一确认上述WO状态为完成且actual TypeScript export与Contract exact。缺失或漂移时停止；不从相邻WO、domain代码或测试实现猜alias。

### 2.2 Owner与真实消费者

- **Concrete domain Item：** 唯一拥有Definition/Patch/Filter/Summary schema、codec、validator、repository adapter、reference/frozen transaction adapter、application Admin service和production conformance factory。
- **ACT-007：** 只拥有factory/descriptor validation、scenario orchestration、seed/evidence digest、observable assertion与testing-only scripted call double；不拥有任何resource truth。
- **ITEM-02/Host：** 唯一拥有Runtime identity、AtomicStore/CAS、immutable raw cursor window、Clock和真实durability。
- **WO-004/005/006：** 分别唯一拥有reference/tombstone transaction seam、frozen truth/use decision seam、process-local callback slots。
- **ACT-008：** 唯一聚合十四个production result与两个N/A assertions；本任务不写matrix。
- **ACT-009：** 唯一做repository bypass的source/import architecture gate；本任务只验证factory暴露面没有writer handle，不替代静态graph proof。
- **消费者：** 14个domain registration tests、ACT-008 matrix和CI；App/Agent/ITEM-30不直接调用runner或拿generic service/repository handle。

### 2.3 明确不做

- 不实现production adapter、repository、stored-record codec、ledger、cursor、reference index、frozen registry、attachment registry、Clock/Host adapter或domain fixture schema。
- 不提供public generic Admin CRUD，不从`@prologue/sdk` App-friendly root导出，不改package/API report；ACT-010才拥有final testing/public export。
- 不让factory input包含`OwnerScope`、runtimeInstanceId、Store/repository handle、policy/capability、Clock、cursor、callback Map、Host claim或product DTO。
- 不用scripted double、MemoryHost或JS Map/mutex冒充cross-process durability、cursor unforgeability、reference/freeze/dispatch transaction或sandbox/secret enforcement。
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
| `packages/sdk/src/testing/admin-conformance.ts` | exported typed descriptor/factory/result、closed validation、scenario runner、observation/evidence digest与stable setup/security failure | production/scripted factory + root seed → production或self-test result | 调用factory与被测typed surface；不直接I/O、写repo或mint Host fact |
| `packages/sdk/src/testing/admin-fixtures.ts` | scenario order/seed helper、synthetic typed fixture builder、ordered scripted factory | safe root seed + closed script → test-only factory | 仅process-local frozen arrays + call index；无resource state owner |
| `packages/sdk/test/item-06/conformance-kit.test.ts` | runner self-conformance、literal seed/evidence vectors、wrong trace/claim/type/runtime boundary tests | production module + scripted double → assertions | 不产生domain pass、Host evidence、JSON fixture或artifact |

## 4. 技术逻辑

### 4.1 Exact exported surface与import边界

实现必须逐字遵循`contract.md`中的这些surface：

- `AdminConformanceCapability/ScenarioId/FaultPoint/HostClaim/ExcludedHostClaims`；
- `AdminConformanceDescriptor/FactoryInput/ScenarioFixture/DurableProjection/Adapter`；
- `AdminConformanceProductionAdapterFactory`与`AdminConformanceScriptedAdapterFactory`；
- `AdminConformanceRunOptions/Result`；
- `runAdminConformanceKit`与`runAdminConformanceScriptedSelfTest`。

本列表当前缺少且只能由页首design blocker关闭的一项，是`AdminConformanceAdapter`上的required typed frozen-use driver。它必须直接引用accepted WO-005 internal application interface，至少允许runner提交exact bundle/receipt/resource/scope并观察typed decision/error；不得暴露Store/frozen registry/capability evaluator/dispatch repository，也不得退化为`(...args: unknown[]) => unknown`。该字段和accepted signature进入Contract前，本节不是可编译开工surface。

production runner只接受`implementationKind="production_adapter"` factory，返回`domainMatrixEligible=true`；scripted入口只接受`scripted_test_double`，返回false。不得用一个`boolean isMock`、optional flag、cast、overload fallback或同一个result shape模糊资格。

Import owner固定：

- Admin types只从accepted `../kernel/admin/*.js` type-import；AdminError factory只从`../kernel/admin/errors.js`；
- 唯一同步SHA只从`../kernel/sha256.js`；不得使用`node:crypto`、WebCrypto或复制SHA；
- `ExactRef/StablePage`等Host types只type-import accepted `../host/contract.js`，runner不import Host implementation；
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

每次adapter必须返回closed typed fixture，字段与Contract exact。definitions含initial/updated/alternate/disabled，patches含update/conflicting/disable，filters含all/none/primary，summary expectation、safe resource IDs、五个idempotency keys、capability digest、expected error cases与optionalattachment。fixture是调用数据，不是durable state；factory不得预写resource来让scenario跳过service。fixture的callback A/B只验证identity，runner不读取function metadata、不调用、不clone/freeze/hash。

fixture必须detached/frozen（callback自身除外），scenarioId/seed exact匹配input。相同factory+descriptor+seed的fixtureDigest必须相同；callback identity、owner/runtime ID、Clock、cursor text与raw object enumeration不进入digest。unsafe/cyclic/accessor/非确定fixture为`CONFORMANCE_SETUP_INVALID`，factory/service后续调用0。

### 4.4 Seed、observation与evidence digest

run options必须closed exact `{suiteVersion:"1",seed}`；seed是1～128 UTF-8 bytes safe ASCII，regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$`，不trim/normalize。scenario按Contract union声明顺序执行，不能由object enumeration或factory重排。

`FRAME(bytes)`为4-byte unsigned big-endian length+bytes；所有SHA只调用accepted helper：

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

descriptorBytes使用fixed field/tag order和FRAME，不对arbitrary object做JSON stringify。observation是module-private closed union，只允许：safe ref/digest receipt、stable error code/retry/recovery、bounded call count、durable digest projection和`assertion=true` tag；不保存typed正文、filter/cursor、owner、Clock、callback或raw error。两次canonical encode必须byte-identical，任何不确定为`CONTRACT_MISMATCH`。

Production passed IDs固定canonical order：`CTR-ITEM-06-001～005`、有attachment capability时`006`、最后`007`；Behavior为applicable `001～012`，attachment absent时不pass`008`而只记录negative absence observation。`BEH-011`在这里仅表示adapter exposed surface无第二writer handle；repo-wide import bypass仍必须由ACT-009证明。Scripted result固定`passedContractIds=["CTR-ITEM-06-007"]`、`passedBehaviorIds=[]`。

### 4.5 Fixed runner control order

1. closed-validate run options与factory outer shape；复制/freeze root seed。
2. validate factory descriptor完整性、capability relation和七项exclusions。失败factory call0。
3. 按fixed scenario order派生seed；调用factory创建所需primary/fresh adapter。只有owner scenario创建foreign/fresh；crash/attachment scenario按case创建same seed/lane restart adapter。
4. 在任何service call前validate adapter kind/descriptor/fixture/attachment presence；production入口见到scripted kind或scripted入口见到production kind为`SECURITY_CLAIM_INVALID`。
5. 只按第4.6节调用typed service/唯一attachment registry；每个call前后按fixture/oracle记录bounded observation。只在明确checkpoint调用read-only `inspectDurableState`，不得用它写、repair或重建receipt。
6. expected Admin/RuntimeHost error必须由accepted factory shape/policy识别；raw/伪造`{code}`一律mismatch。runner不得包装expected Host error成AdminError。
7. 单scenario全部assertion通过后计算outcome digest；失败立即抛稳定kit error，不计算success result、不继续其他seed制造pass。
8. 全部applicable scenario通过后计算一次evidence digest并返回detached/deep-frozen result。ACT-007不写domain matrix、文件或artifact。

### 4.6 十类scenario exact oracle

| Scenario | Production calls | 必须通过的oracle |
|---|---|---|
| `happy-crud` | create primary/secondary → exact get → list(all/primary) → update primary → delete primary | revision 1→2→tombstone3；summary order/allowlist exact；receipt refs/digests frozen；delete policy等于descriptor |
| `validation-error-parity` | extra/accessor/proxy/unsafe definition/filter/input；existing create、absent/stale update/delete、same-key different payload；按descriptor触发policy errors | `ADMIN_INPUT_INVALID/RESOURCE_ALREADY_EXISTS/RESOURCE_NOT_FOUND/REVISION_CONFLICT/RESOURCE_TOMBSTONED/RESOURCE_IN_USE/DELETE_NOT_ALLOWED/QUERY_INVALID/CURSOR_INVALID/REF_STALE/FINGERPRINT_MISMATCH/RESOURCE_DISABLED/RESOURCE_REVOKED/RESOLUTION_DENIED/ATTACHMENT_* /IDEMPOTENCY_CONFLICT`只在applicable case出现，code/message/retry/recovery exact；pre-validation effect0 |
| `copy-freeze-immutability` | mutate caller definition/patch/filter/ref/descriptor after call；attempt mutate snapshots/pages/receipts/errors/bundle/lease metadata | input后改不影响facts；所有metadata recursive frozen/no alias；callback未被runner/registry freeze或inspect；private marker不进error/evidence |
| `owner-isolation` | primary create后，把其safe exact ref交给foreign get/update/delete；比较两projection | foreign同形`RESOURCE_NOT_FOUND`且无currentRevision/owner；foreign rows/receipts0；factory input无raw authority |
| `idempotency-crash-replay` | same command、different fingerprint、A→B→A；四faultPoint分别fresh/restart same namespace | same replay byte-equivalent；different conflict在resource/Clock/guard前；prepared只重放exact phase；freeze commit loss先get原row；无revision+1 |
| `mutation-concurrency` | two update Promise并发，同exact expected revision、不同keys | exactly one success/one`REVISION_CONFLICT`；projection只有winner revision；无last-write-wins或runner mutex |
| `tombstone-policy` | descriptor fixed capability/policy；delete exact/duplicate/different key；get previous/tombstone/other ref；factory预置的reference race case | capability唯一触发；同registration只执行其policy；minimal tombstone/no body；reference race observation只测adapter result，不宣称scripted transaction proof |
| `query-window-cursor` | create rows使name/flags与ID order不同；list all/none/primary；sparse/empty continuation；changed query/replay/tamper case由production factory的existing Host adapter提供 | one raw page/call；原raw order；tombstone skip；Host digest/cursor pass-through；invalid映射`CURSOR_INVALID`；kit无token parse/sign/cache；密码学/single-use/restart仍excluded |
| `frozen-resolution` | freeze exact refs+fingerprints、same/different key、stale/fingerprint/disabled/tombstone；accepted resolveForUse执行descriptor fixed policy | receipt旧snapshot exact、不silent latest；replay不重复Clock/read；preserve/revoke/deny与capability/attachment precedence exact；dispatch guard只观察accepted owner结果，不由kit模拟 |
| `attachment-lifecycle-restart` | 仅attachment capability：attach same/different callback、version/fingerprint drift、two leases、resolve/detach order、ABA、restart/reattach | 使用adapter唯一registry；same retry原receipt、duplicate/mismatch不替换；lease/detach线性化；restart missing、exact reattach new receipt；无第二Map/lease owner |

Descriptor无attachment capability时最后scenario只断言`fixture.attachment===null`且adapter无`attachments`，结果不pass CTR-006/BEH-008。Delete disabled只出现在scripted/self-test或未来正式disabled registration；当前十四kind enabled，production runner不临时改descriptor来覆盖disabled。

### 4.7 Scripted test double的唯一允许形态

`admin-fixtures.ts`可以导出`createScriptedAdminConformanceFactory`和typed script builders，但factory必须固定`implementationKind="scripted_test_double"`。每个scenario script是immutable ordered union：expected method tag + expected bounded input digest/tag + typed return value或accepted error。service method只比较next expected tag、返回/抛预写fact并把index+1；unexpected/missing/extra call为test-only `CONTRACT_MISMATCH`。

禁止script根据resource current state计算revision、CAS、query filter、tombstone policy、bundle或lease；禁止Map、repository object、cursor token generator、callback slot或restart copy。它可用两个不同opaque callback references作为预写return值，但不能执行/inspect。focused test必须证明：correct script self-test成功但不可进入matrix；wrong receipt/error/call count/exclusion被runner拒绝；把scripted factory cast为production仍`SECURITY_CLAIM_INVALID`。

### 4.8 Error、取消、并发、crash与redaction

| 触发 | Kit stable error | Effect |
|---|---|---|
| malformed options/factory/descriptor/fixture、capability/schema/seed mismatch | `CONFORMANCE_SETUP_INVALID / never / fix_input` | 对应scenario service 0；无partial result |
| adapter receipt/error/state/copy/freeze/call-count/fixture determinism违约 | `CONTRACT_MISMATCH / never / contract_review` | 停止run；不更新matrix或伪造pass |
| scripted冒充production、host exclusion缺失/扩张/标pass、result资格伪造 | `SECURITY_CLAIM_INVALID / never / contract_review` | factory/service尽可能前置0；无evidence |

outer caller在run前取消就不调用runner。runner不新增Signal/timeout API；开始后的adapter call可能有durable outcome，kit不伪造rollback。crash/response-loss只通过production factory fault point和same seed/lane restart观察accepted owner的事实；scripted trace只测试runner分支。任一outcome unknown保持被测RuntimeHost error，kit不猜success。

error/result/log只含safe kind、root seed/scenario digest、scenario ID、CTR/BEH ID、stable code/policy、call count与digest。definition/patch/filter/summary/cursor、owner/runtime ID、callback/function text、Clock、Store bytes、secret/body/auth metadata、raw cause/stack/path一律不进入。

## 5. Contract

### CTR-ITEM-06-007

- **Surface：** `runAdminConformanceKit`、`runAdminConformanceScriptedSelfTest`以及Contract定义的typed descriptor/factory/input/fixture/result；仅testing source，非App generic CRUD。
- **输入 / 输出：** production factory + safe root seed → fixed ten-scenario typed adapter run → frozen production result；scripted factory → runner self-test result，永不domain eligible。
- **稳定错误：** `CONFORMANCE_SETUP_INVALID`、`CONTRACT_MISMATCH`、`SECURITY_CLAIM_INVALID`；被测Admin/RuntimeHost errors只作为exact oracle并保留原owner。
- **Mock / 消费方：** ordered scripted double只消费预写typed trace；production factory由14个领域提供并接ACT-008/CI。Memory/scripted不证明七项Host claims。
- **版本：** suite major1；新增向后兼容scenario为minor，但factory input、descriptor字段/顺序、seed/evidence preimage、result资格或Host exclusion集合变化为breaking/security review。

### CTR-ITEM-06-001～006

- kit只经`TypedAdminService`和optional唯一`ExecutableAttachmentRegistry`观察accepted contract；不import内部repository/Port或复制算法。
- Production result按capability列出applicable CTR。缺optional attachment只做negative absence，不标CTR-006 pass。
- CTR-005 actual surface尚未accepted，是页首唯一design blocker；执行者不得用candidate WO-005签名先写。

### BEH-ITEM-06-001～012

- 十scenario分别覆盖happy、validation、cancel/response-loss边界、idempotency、crash、concurrency、frozen delete、attachment restart、cursor consistency、redaction、exposed single owner与Mock/domain parity。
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

- 所有WO-001～006 predecessor source/test/fixture；缺export或semantic时回到对应WO设计，不偷改。
- `packages/sdk/src/kernel/admin/public.ts`、`packages/sdk/src/testing/item-06.ts`、package.json/lockfile、API report；这些归ACT-010。
- ACT-008 matrix、ACT-009 write-owner script/test、任何domain registration/repository/service、ITEM-02/04/10/12/Rust/Tauri/Host文件。
- Item README/plan/contract/behavior、roadmap、产品文档、artifact/evidence目录；这些仅本次设计阶段同步，执行阶段不得改。
- JSON fixture、第二SHA/AdminError/type、generic unknown bag、repository/Map/mutex/cursor/frozen registry/callback or lease owner、Date/random/environment/path、callback serialization/invocation。

## 7. 验收

### 7.1 Focused cases

| Case | 触发 | 必须观察到 |
|---|---|---|
| `CASE-01 descriptor` | valid production descriptor | deep-frozen copy；capability/delete/sort/schema/exclusion exact；factory尚未调用 |
| `CASE-02 descriptor invalid` | duplicate/out-of-order capability、delete mismatch、schema/version/sort/extra/accessor/proxy | `CONFORMANCE_SETUP_INVALID`；factory/service0 |
| `CASE-03 host claims` | 删除/改名/extra exclusion或标pass | `SECURITY_CLAIM_INVALID`；无result |
| `CASE-04 seed vectors` | 同/异root seed与十scenario IDs | literal scenario SHA exact；fixed order；同值稳定、任一输入变化改变；无random/Date |
| `CASE-05 factory input` | runner请求fresh primary/foreign/restart和fault point | 每次closed exact input；无owner/runtime/Store/policy override；错误lifecycle拒绝 |
| `CASE-06 fixture` | typed fixture repeated same seed、callback markers | digest/typed facts稳定且metadata frozen；callback不进digest、不freeze/inspect；drift拒绝 |
| `CASE-07 happy` | scripted correct CRUD trace | runner调用顺序、refs/revisions/digests/summaries exact；self-test result不可domain eligible |
| `CASE-08 errors` | 每个applicable Admin error与RuntimeHost error；伪`{code}` | exact code/message/retry/recovery被接受；wrong/伪造拒绝；raw cause不泄漏 |
| `CASE-09 copy/freeze` | mutate inputs/outputs与private marker | no alias/deep freeze；callback例外保持opaque；evidence无marker |
| `CASE-10 owner` | primary/foreign trace | foreign not-found无currentRevision/owner且zero write；无第二owner handle |
| `CASE-11 replay/crash` | same/different/A→B→A、四fault points | expected call count和terminal exact；wrong repeated Clock/prepare/guard/read被拒绝 |
| `CASE-12 concurrency` | two update outcomes | exactly one success/one conflict；both-success/both-LWW拒绝 |
| `CASE-13 tombstone` | enabled/disabled synthetic descriptor、三policy scripts | capability/policy唯一oracle、minimal tombstone、same/different replay；script不获production资格 |
| `CASE-14 query` | sparse/empty continuation、changed/replay cursor trace | one raw-page observation、cursor pass-through与error mapping；无第二token/cache |
| `CASE-15 frozen resolution` | accepted CTR-005 signature的replay/stale/disabled/policy trace | old exact snapshot、error precedence、call count/guard observation exact；旧candidate signature不能编译通过 |
| `CASE-16 attachment` | attach/retry/duplicate/mismatch/lease/detach/restart trace | 唯一registry call sequence；callback identity保持；script无Map/state owner |
| `CASE-17 optional absence` | descriptor无attachment | fixture null/adapter field absent；CTR-006/BEH-008不标pass；不创建stub registry |
| `CASE-18 wrong trace` | wrong call order/value/error/digest/extra call | `CONTRACT_MISMATCH`、无partial result |
| `CASE-19 scripted spoof` | cast scripted factory/result为production | runtime `SECURITY_CLAIM_INVALID`；ACT-008无法消费 |
| `CASE-20 evidence` | correct scripted run两次 | literal scenario/evidence digests exact、result recursive frozen/no alias、只pass CTR-007/zero BEH |
| `CASE-21 source scan` | 扫描两个production testing files | 无domain import/Store/Map/mutex/cursor signer/repository/frozen/attachment state、Node crypto/Date/random/callback invocation、unknown bag |

### 7.2 必跑命令

全部`cwd=/Users/yijunwang/code/prologue`、expected exit`0`。

#### VAL-ITEM-06-014（focused Vitest，timeout 180s）

```bash
corepack pnpm exec vitest run packages/sdk/test/item-06/conformance-kit.test.ts
```

#### VAL-ITEM-06-015（ES2024 / NodeNext complete strict exact three-file surface，timeout 120s）

```bash
corepack pnpm exec tsc --noEmit --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/testing/admin-conformance.ts packages/sdk/src/testing/admin-fixtures.ts packages/sdk/test/item-06/conformance-kit.test.ts
```

当前仓库无配置好的lint script/linter；本WO不新增依赖。Item聚合`VAL-ITEM-06-002`由维护者集成时另跑，但不能替代focused gates。ACT-008/009/010未完成不会阻塞上述两条；WO-005 accepted focused validation必须先成为本页execution prerequisite。

### 7.3 Definition of Done

- [ ] `DOD-01` 页首唯一design blocker关闭，WO-001～006全部完成验收；恰好三个allowlist文件修改。
- [ ] `DOD-02` production/scripted factory在type和runtime均不可混淆；scripted result固定不具domain matrix资格。
- [ ] `DOD-03` descriptor/factory input/fixture closed validation、十scenario seed与literal digest vectorsexact；无raw authority/Host override。
- [ ] `DOD-04` success/error/copy-freeze/owner/replay/crash/concurrency/tombstone/query/frozen resolution/attachment全部按accepted Contract通过。
- [ ] `DOD-05` kit调用existing typed service/唯一registry，无第二mutation/query/reference/frozen/attachment/cursor owner；scripted double只有ordered trace。
- [ ] `DOD-06` 七项Host-only claims在descriptor/result exact excluded；Memory/scripted/production observable test均未冒充Host transaction/security证据。
- [ ] `DOD-07` result/evidence recursive frozen、deterministic、redacted；无definition/filter/cursor/owner/callback/raw cause/path泄漏或partial pass。
- [ ] `DOD-08` `VAL-ITEM-06-014/015`及适用Item aggregate全部exit0；test未删case、放宽oracle、动态改expected或用cast制造资格。

## 8. 失败与恢复

- 当前CTR-005 blocker未关闭时零产品写入；只能由对应source owner先收敛WO-005及跨Item contracts。
- options/descriptor/fixture failure在adapter service前，只有safe kit error，无durable effect。
- scenario进行中失败可能已有真实adapter durable fact；每scenario使用isolated seed namespace，runner不rollback/reset/purge。修复adapter后用新explicit root seed重跑；不能静默换seed覆盖原失败。
- response loss/crash只以same scenario seed/lane和accepted factory restart path恢复；prepared/terminal/frozen truth按各owner对账。scripted trace不能成为恢复证据。
- runner失败不返回partial `AdminConformanceResult`、不写matrix/artifact。ACT-008只消费完整production result。
- 若实现需要改变public/Port Contract、CTR-005 signature、descriptor/factory/result/preimage、Host exclusions、owner或allowlist，停止并先修订Item设计与本页；不用代码或宽松test反向定义规格。
- rollback只限本WO三个文件，不覆盖用户或并行任务改动。

## 9. 开工顺序

1. 先关闭页首WO-005 source design blocker；本页保持`incomplete/blocked`时不得写三个目标文件。
2. 维护者核对accepted WO-001～006 exports/validations与本页第2/5节；CTR-005一致后改本页`设计状态=ready`，六个WO都完成后改`执行状态=ready`。
3. 先实现descriptor/factory/seed/observation pure layer，再实现scenario orchestration与evidence，最后实现ordered scripted double和focused tests。
4. 只修改第6节三个allowlist文件，运行`VAL-ITEM-06-014/015`和source scan；失败不扩大范围或修改expected制造通过。
5. 交付只报告三个改动文件、两条authoritative命令结果、production/scripted资格测试、Host exclusions和真实未决项；维护者审查后更新状态。
