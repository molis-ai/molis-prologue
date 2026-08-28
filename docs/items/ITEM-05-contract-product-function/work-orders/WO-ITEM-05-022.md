# WO-ITEM-05-022 Function core direct-strict Contract / safety correction

> 紧邻解阻 correction：关闭 accepted Function public→core topology 暴露的 TypeScript strict debt，并把被裸 cast / 宽值掩盖的非法 foreign outcome、wire request 与共享 byte buffer 改为 fail closed。合法输入及既有成功/错误行为保持不变，但本 WO 不是“完全 behavior-preserving”的机械类型整理。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-022` / `CTR-ITEM-05-179` |
| 设计修订 | `11` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 gate | `done/accepted`；fresh scoped A级Contract review=`ACCEPT 0/0/0`；首轮implementation review=`REJECT 0/1/0`后已关闭spoofable Uint8Array/SAB backing P1，fresh implementation re-review=`ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `Function Contract、安全与 direct-strict baseline correction` |
| 已满足前置 | `WO-ITEM-05-016`～`020` 均 `done/accepted`；不依赖 `WO-ITEM-03-029` |
| 直接后继 / 解锁 | `WO-ITEM-27-013` direct strict gate；`WO-ITEM-05-021` implementation gate |
| 迁移分类 | `全新内部纠偏`；vendor copy=`0` |

## 1. 功能与目标

`packages/sdk/src/app-data/adapters/secure-record-commit-service.ts` 合法消费 public `validateJsonValueAgainstCompiledSchemaV1`。accepted CTR-173要求该public facade经 `function/core/index.ts` named投影，而不是deep import Application。用§7 exact strict命令编译当前baseline，会沿该真实消费者链暴露 **29项**既有Function core diagnostics；这使`WO-ITEM-27-013`不能通过direct strict，也会使后续021从core index投影M2 source时携带同一债务。

完成后，任何真实消费者沿accepted public→core index路径运行相同strict flags均为0 diagnostics。对**合法输入**，既有成功/错误object、digest/preimage、状态、调用顺序、receiver与call count逐字不变；对原先被宽值或cast误接纳的非法输入，按本页§3改为稳定fail-closed。这是安全/Contract纠偏，不得用“behavior-preserving”掩盖。纠偏不等待Model，可以与03-029并行。

非目标：不实现M2 Function，不修改AppData，不窄化public facade，不新增/删除public或package runtime export；internal core export唯一例外是新增compiled-binding verifier runtime与validator Result/Port两个exact named type projection。不重构旧prepare/run DAG，不改合法payload/schema/digest/state/error priority，不修改测试期望来隐藏失败，不为021发明Model/Session seam。禁止`@ts-ignore`、`@ts-expect-error`、关闭strict flag、`skipLibCheck true`、`any`、`as unknown as`及裸`as PreparedProductFunctionRunV1`。

## 2. 必要背景与系统边界

当前29项按TypeScript code恰为：`TS2322=15`、`TS2339=9`、`TS2345=2`、`TS2352=1`、`TS2375=1`、`TS2698=1`。实际分布是 **10个source**（不是口头初估的9个）：

| diagnostics | source | correction边界 |
|---:|---|---|
| 1 | `core/application/prepare-product-function-outcome.ts` | closed验证foreign ready outcome，并把完整`binding.object`恰一次交本WO在既有Binding compiler owner文件新增的`verifyCompiledProductFunctionPreparationBindingV1`；随后校验top-level关系并以真实typed constructor表达`PreparedProductFunctionRunV1`。unknown/symbol/accessor/throwing或descriptor-violating Proxy/foreign ref不得被裸cast接纳；可观察行为等同plain data的transparent Proxy不虚假承诺可识别 |
| 1 | `core/application/run-function.ts` | 保持ExactRef checked decode与fresh frozen copy，修正literal `kind` widening |
| 2 | `core/application/run-product-function-begin.ts` | begin/release各自返回自己的closed error/result union；不得让release伪装begin success |
| 1 | `core/application/run-product-function-prepared-attempt-admit.ts` | 修正多个阶段value intersection的同名`phase`冲突；runtime field/value不变 |
| 2 | `core/application/run-product-function-prepared-attempt-attest.ts` | 将已验证request投影成existing proof request type，并保持BELAY result→ATTEST projection字段逐字 |
| 13 | `core/application/run-product-function-prepared-attempt-bound.ts` | 关闭wrong-kind optional ref与`never` intersection连锁；不改dependency顺序、fallback或revision行为 |
| 1 | `core/application/run-product-function-prepared-attempt-seize.ts` | 用Model owner既有`validateProviderWireRequest` closed验证并owned-copy `request`后再投影；`null/{}`、accessor、throwing/revoked/descriptor-violating Proxy不得进入success；可观察行为等同plain data的transparent Proxy按Model validator结果处理 |
| 1 | `core/domain/prepare-binding-model-resolution.ts` | `exactOptionalPropertyTypes`下只在present时写`purposeBinding`；absent仍真正absent |
| 1 | `core/domain/prepare-core.ts` | 明确owned `ArrayBuffer` byte边界；合法bytes的canonical结果不变，`SharedArrayBuffer` backing一律拒绝且返回值不别名caller buffer |
| 6 | `core/domain/prompt-intent-receipt.ts` | 各compile/fact helper把shared digest error映射为自己的declared error union；success字段、preimage、bytes/digest不变 |

其中27项只修正strict type表达；另外两类已知非法值接纳与shared-buffer边界按§3纠正。若任一其他项只能通过改变合法payload、状态、digest、error优先级或调用次数解决，立即停止并升级Contract review，不得机会式扩张。

## 3. 架构位置与调用链

唯一owner是ITEM-05 Function core。真实链保持：

```text
AppData secure-record consumer
→ function/public/compiled-schema-validation.ts
→ function/core/index.ts
→ application/compiled-schema-validation.ts
```

本 WO 的唯一写 owner 是 Function core/adapter及其topology truth；public facade、AppData消费者、Session/Model producer均不修改，core index只允许新增compiled-binding verifier runtime与validator Result/Port两个internal named type export。控制顺序固定为：caller closed decode → existing Function owner/dependency call → foreign BindingV1或wire result恰一次交各自owner validator → typed owned projection → existing frozen result/error。不得新增I/O、retry、catch-all、fallback、ref arithmetic、latest lookup或dependency execute。

冻结的三项纠偏：

1. **prepare outcome。** `outcome="resume",stage="ready"`只接纳Session producer的closed top-level keys `outcome,stage,facts,operationRef,attemptRef,binding`与既有optional `run`；`binding`只接纳`bindingDigest,preparedFingerprint,object`。现有`compileProductFunctionPreparationBindingV1`消费的是编译前top-level `sessionRef/operationRef/attemptRef`与`functionEntries/contractEntries`，不得拿它直接验证Session返回的编译后BindingV1。本WO在同一Domain owner文件新增且只新增runtime `verifyCompiledProductFunctionPreparationBindingV1(input:unknown): ProductFunctionPreparationBindingCompileResultV1`：它closed读取exact required 22键`inputResource,inputValidationReceipt,promptBuilder,functionRef,inputContractRef,outputContractRef,functionFingerprint,inputContractFingerprint,outputContractFingerprint,operationDeadlineDigest,functionBundleRef,functionBundleReceiptDigest,contractBundleRef,contractBundleReceiptDigest,modelResolution,schemaVersion,bindingKind,commandFingerprint,preparedFingerprint,bindingDigest,functionResources,contractResources`，另允许optional `outputSemanticValidator`；用fail-safe own-enumerable data descriptor从raw `inputResource`只取得`sessionRef/operationRef/attemptRef`，把它们补回compiler输入，并把`functionResources/contractResources`映射为`functionEntries/contractEntries`，其余字段原样forward后恰调用existing compiler一次。nested ref本身及其与inputResource的关系仍只由existing compiler chain closed decode；新增verifier不得另写ref grammar或把descriptor读取当验证成功。它返回compiler的frozen typed BindingV1或同一`CONTRACT_MISMATCH`。任何missing/extra/symbol/accessor/throwing/revoked/descriptor-violating Proxy均由该owner稳定拒绝。`commandFingerprint`通过既有claimed-digest chain；`functionResources`必须是与`functionRef/functionFingerprint`逐字匹配的canonical exact 1-tuple，`contractResources`必须是按existing `(ref.id,ref.revision)`升序与两组Contract ref/fingerprint逐字匹配的canonical exact 2-tuple，而不是固定input/output角色顺序。可观察行为等同plain data的transparent Proxy无法由JavaScript可靠辨认，按owner可观察own-data结果处理，不把对象身份当安全证据。Application对raw `binding.object`只调用这个新增verifier一次，不维护第二份BindingV1 key allowlist或结构decoder；随后只消费owner返回的frozen typed BindingV1，用existing ExactRef owner decoder校验`operation/attempt/session/product-function/frozen-resource-bundle/contract` refs。returned handle的`operationRef/attemptRef`必须取inspect给出的current live refs；nested `inputResource.operationRef/attemptRef`是资源写入时snapshot，只要求与live refs `kind + id`相同，revision允许且在真实ready/restart中预期不同，绝不能按revision equality拒绝合法producer。ID drift仍reconcile；inner `bindingDigest/preparedFingerprint`与outer claims仍逐字绑定。最后用显式typed object literal构造并freeze `PreparedProductFunctionRunV1`，其中`commandFingerprint/functionResources/contractResources`只作为内部BindingV1完整性证据，不进入returned handle；禁止`Record<string, unknown>`转型为handle。malformed/unknown/foreign-kind ref/field稳定返回`{status:"error",error:{code:"RECONCILIATION_REQUIRED",retry:"never",recovery:"reconcile"}}`；`inspectProductFunctionPreparation`恰为1次，compiled-binding verifier及其内部compiler对ready object各恰为1次，mutation/后继dependency/returned handle均为0。
   因`prepare-binding-compile.ts`进入本WO allowlist与zero-forbidden oracle，existing compiler当前的`as unknown as Record<string, unknown>`必须在同一文件改为typed explicit BindingV1 projection，不改变required/optional keys、field identity、freeze层级、error或调用次数；新增verifier与existing compiler均不得新增type assertion、`any`或第二decoder。
2. **prepared-attempt seize request。** Function core不得跨域import Model。`run-prepared-attempt-dependencies.ts`新增且只新增以下generic Result/Port；generic只传递owner-validated opaque value，不声明、复制或解释Model wire DTO：

```ts
export type RunPreparedAttemptProviderWireRequestValidationResultV1<Value> =
  | Readonly<{
      readonly status: "ok";
      readonly value: Value;
      readonly bodyDigest: `sha256:${string}`;
    }>
  | Readonly<{
      readonly status: "error";
    }>;

export interface RunPreparedAttemptProviderWireRequestValidationDependencyPort<Value> {
  validate(input: unknown): RunPreparedAttemptProviderWireRequestValidationResultV1<Value>;
}
```

Function adapter `provider-wire-request-validation.ts`唯一消费`model/core/index.ts` named export `validateProviderWireRequest`。为使跨模块owner边界可机械证明，该adapter source冻结为exact四个top-level statement：(a) 唯一value import是从`../../model/core/index.js`无alias named import `validateProviderWireRequest`；(b) 唯一type import是从`../core/ports/run-prepared-attempt-dependencies.js`无alias named import前述Result与Port；(c) 非export顶层`function validate(input: unknown): RunPreparedAttemptProviderWireRequestValidationResultV1<ReturnType<typeof validateProviderWireRequest>>`，body只有一个`try/catch`，try内先且只执行`const value = validateProviderWireRequest(input)`，再直接返回frozen exact `{status:"ok",value,bodyDigest:value.bodyDigest}`，无catch variable的catch只直接返回frozen exact `{status:"error"}`；(d) exported zero-arg `createProviderWireRequestValidationAdapterV1(): RunPreparedAttemptProviderWireRequestValidationDependencyPort<ReturnType<typeof validateProviderWireRequest>>`的body只有exact `return Object.freeze({validate})`。两个function均不得有generic type parameter、generator、async或optional-chain metadata；三个owner/freeze call不得有type argument或`questionDotToken`；两个import不得有attributes/assert clause，整文件不得出现`ImportTypeNode`。禁止任何其他value/type import、export-from、ImportEquals、dynamic import、`require/createRequire`、alias、reflection/eval/`arguments`、nested function/class、decoy或unreachable/conditional/early-return branch；adapter不得增加第二decoder或读`input`其他字段。

`run-product-function-prepared-attempt-seize.ts`同时冻结以下type/factory变化，不留writer猜测：`ProductFunctionRunPreparedAttemptSeizeValueV1<WireRequestValue = unknown>`必须由`Omit<ProductFunctionRunPreparedAttemptPeekValueV1,"request">`与本阶段字段相交，从类型上删除peek中的旧`ProductFunctionRunPreparedAttemptProofRequestV1`后，再声明`readonly request: WireRequestValue`；对应`ProductFunctionRunPreparedAttemptSeizeResultV1<WireRequestValue = unknown>`与`ProductFunctionRunPreparedAttemptSeizePort<WireRequestValue = unknown>`把同一generic value贯穿success/prepare/execute，不用cast。typed factory overload新增第三generic `WireRequestValue`，input exact required keys按此序为`operation,intentProfilePrepare,providerWireRequestValidation`：最后一项类型恰为`RunPreparedAttemptProviderWireRequestValidationDependencyPort<WireRequestValue>`；raw overload仍只接`unknown`。runtime `FACTORY_KEYS`同步为exact三键，factory closed capture `providerWireRequestValidation.validate` own-data method与original receiver，缺失、extra、symbol、accessor、Proxy或非function均同步抛既有`RUNTIME_OPTIONS_INVALID`且后续call=0。

caller与peek仍先按现有顺序校验，`intentProfilePrepare.prepare`恰调用1次；只有foreign result声明success且其existing envelope字段可读取后，才把foreign `request`原值交captured validator恰1次。core只closed验证Function-owned adapter envelope exact keys：success恰`status,value,bodyDigest`，error恰`status`；success的`value`作为opaque `WireRequestValue`只进入最终frozen result，不重读内部字段。最终success projection用`...peeked.value`后由最后的`request: adapterResult.value`覆盖旧request，并由上述`Omit` result type静态证明替换关系，不做destructure decoder、不cast、不复制Model DTO；另外必须绑定三方digest：`adapterResult.bodyDigest === foreign result.requestBodyDigest === durable peek.requestBodyDigest`。任一方即使内部自洽，只要与另两方漂移仍fail closed。`null`、`{}`、accessor、throwing/revoked/descriptor-violating Proxy、unknown key、三方digest/body不匹配均稳定映射同一`RECONCILIATION_REQUIRED / never / reconcile`；可观察行为等同plain data的transparent Proxy按Model validator结果处理。`providerEffect=0`、execute/dispatch/network=0、后继dependency=0，不重放prepare。合法request的字段、body bytes/digest及既有dependency receiver/call count保持；新增validator对foreign success恰为1次，pre-success failure为0。
3. **prepare-core bytes。** 三个canonical-byte输入只接纳由ordinary `ArrayBuffer` backing的真实`Uint8Array`，进入digest/frame前复制为owner bytes；`SharedArrayBuffer` backing、spoofed cross-shape、accessor或throwing/descriptor-violating Proxy返回`{status:"error",code:"FUNCTION_PREPARE_INPUT_INVALID"}`。可观察行为等同合法`Uint8Array`的transparent Proxy不作为可实现的独立身份分类；安全边界依赖真实view/backing与owned copy，而非Proxy身份。合法输入的bytes/preimage/fingerprint逐字不变；调用后修改caller buffer不得改变已返回bytes或fingerprint。

其余7个source严格保持既有runtime分支；prompt fact/receipt shared digest error只做declared union映射，正常fact preimage与两次相同输入digest不变。

## 4. 技术逻辑

未来writer只可修改以下14个source（10个diagnostic owner + 1个BindingV1 verifier owner + 1个Function Port + 1个Function adapter + 1个internal core index）与14个直接behavior/domain/topology tests；本WO和Item文档不在implementation allowlist：

```text
packages/sdk/src/function/core/application/prepare-product-function-outcome.ts
packages/sdk/src/function/core/application/run-function.ts
packages/sdk/src/function/core/application/run-product-function-begin.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-admit.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-attest.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-bound.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-seize.ts
packages/sdk/src/function/core/domain/prepare-binding-compile.ts
packages/sdk/src/function/core/domain/prepare-binding-model-resolution.ts
packages/sdk/src/function/core/domain/prepare-core.ts
packages/sdk/src/function/core/domain/prompt-intent-receipt.ts
packages/sdk/src/function/core/ports/run-prepared-attempt-dependencies.ts
packages/sdk/src/function/adapters/provider-wire-request-validation.ts
packages/sdk/src/function/core/index.ts
packages/sdk/test/item-05/prepare-product-function-outcome.test.ts
packages/sdk/test/item-05/run-function.test.ts
packages/sdk/test/item-05/run-product-function-begin.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-admit.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-bound.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts
packages/sdk/test/item-05/prepare-binding-compile.test.ts
packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts
packages/sdk/test/item-05/prepare-core.test.ts
packages/sdk/test/item-05/prepare-core-bytes.test.ts
packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts
packages/sdk/test/item-05/run-product-function-prompt-fact.test.ts
packages/sdk/test/item-05/function-core-boundary.test.ts
```

禁止修改 `function/public/compiled-schema-validation.ts`、AppData/Model/Session source、API baseline、package/composition、architecture scanner、GOAL/roadmap。`function/core/index.ts`只允许：(a)在existing `run-prepared-attempt-dependencies.ts` named type export block新增`RunPreparedAttemptProviderWireRequestValidationResultV1`与`RunPreparedAttemptProviderWireRequestValidationDependencyPort`两个internal type projection；(b)从existing `prepare-binding-compile.ts` named export block新增runtime `verifyCompiledProductFunctionPreparationBindingV1`。三者都只是internal core projection，不进入public/package/API。`function-core-boundary.test.ts`只允许：(a)把既有三个adapter归组为`REGISTRY_ADAPTERS`，保留其ExactRef/`Object.isFrozen`专属断言；(b)以`ADAPTERS=[...REGISTRY_ADAPTERS,newWireValidatorAdapter]`只服务全部adapter的topology/TARGETS检查，新adapter不得被迫导入ExactRef或加入无意义registry逻辑；(c)修正`coreBoundaryViolations`使Function core拒绝除Kernel/本Function外的任意foreign module `core` import，并保留三个既有mutant全部被杀；(d)覆盖新增Result/Port及compiled-binding verifier的exact core-index projection与adapter-only Model edge；(e)用同一structural predicate和本WO direct-strict flags对canonical tiny adapter与mutation matrix同时验收。Function core只能依赖新增窄Port，不得import Model；只有新增Function adapter可从`model/core/index.ts` named import既有owner validator。不得新增shim/barrel/第二个compiled-Binding decoder、改变public export direction或跳过diagnostic source。

## 5. Contract

### CTR-ITEM-05-179

**Surface：** ITEM-05 Function core内部的compiled BindingV1 verifier、foreign prepared outcome closed projection、provider wire request validation dependency Port、唯一Model-owner validation adapter、prepared-attempt seize typed projection、canonical byte ownership边界，以及`function/core/index.ts`对新增verifier runtime与Result/Port两个type的internal named projection。implementation只能修改§4的14个source与14个直接测试，不增加public/package runtime export。

**输入 / 输出：** 输入分别为Session producer的foreign ready outcome、Function dependency返回的foreign provider wire request、以及三个canonical-byte `Uint8Array`。新增verifier接收编译后22 required + 1 optional BindingV1，内部映射resources→entries并复用existing compiler返回同一frozen typed BindingV1/error；合法foreign ready outcome再生成不含`commandFingerprint/functionResources/contractResources`的typed owned `PreparedProductFunctionRunV1`。合法wire request经Model owner validator后以opaque generic value替换旧request并绑定三方body digest；合法bytes在digest/frame前复制为owner-owned ordinary `ArrayBuffer` view。

**稳定错误：** malformed/unknown/foreign-kind ref、field、digest、adapter envelope、wire request或binding claim唯一映射既有 `RECONCILIATION_REQUIRED / never / reconcile`；非法 canonical byte view唯一映射既有 `FUNCTION_PREPARE_INPUT_INVALID`。不得泄漏 foreign object、raw `TypeError`、正文、bytes或未授权上下文，不新增错误码或改变合法路径错误优先级。

**Mock / 消费方：** 直接生产消费者为 AppData `secure-record-commit-service.ts`、后继 `WO-ITEM-05-021` 与 `WO-ITEM-27-013` direct-strict gate；真实 Model owner validator通过新增 Function adapter消费。§7 direct tests、topology mutants、canonical/mutant AST matrix与direct-strict root共同验收；Mock只证明Function Contract和控制顺序，不替代Model/Host安全证据。

**版本：** Contract `CTR-ITEM-05-179`，design revision `11`。revision 10其余Result/Port generic签名、adapter exact四语句形状、seize三依赖factory closed shape、三方digest关系及ordinary-buffer owned-copy边界原样保留；revision 11把prepare outcome的BindingV1闭集纠正为accepted producer的22 required + 1 optional字段，冻结同一Domain owner内新增compiled-binding verifier、resources→entries映射复用existing compiler、canonical Contract ref排序、internal core projection及三个内部字段不投影。改变这些字段、顺序、error mapping、dependency call count或core/adapter依赖方向均需重新做A级Contract review。

## 6. 行为与边界

- 29 diagnostics逐项清零且不得产生新diagnostic；§2每个source至少由对应direct test覆盖其normal/error或invalid branch。
- `prepare-binding-compile.test.ts`必须直接覆盖新增`verifyCompiledProductFunctionPreparationBindingV1`：existing compiler产出的完整BindingV1与optional validator均成功、frozen且逐字段相等；missing/extra/symbol/accessor/throwing/revoked/descriptor-invalid Proxy、`inputResource`的session/operation/attempt missing/accessor/wrong-kind/drift、malformed `commandFingerprint`、function 1-tuple或contract 2-tuple wrong length/order/kind/ref/fingerprint均`CONTRACT_MISMATCH`。Contract tuple order按existing `(ref.id,ref.revision)`升序，不能把input/output角色顺序写成oracle。
- `prepare-product-function-outcome.test.ts`新增foreign-ready adversarial table：top-level/binding extra或missing field、accessor、throwing Proxy、revoked Proxy、descriptor-invariant-violating Proxy，以及top-level/binding各自的own symbol key；raw object adversarial由上述Domain owner test直接覆盖，Application另至少各有一个compiled-binding verifier失败透传case。另覆盖wrong-kind top-level `operationRef/attemptRef`、nested `sessionRef`及`functionRef/functionBundleRef/inputContractRef/outputContractRef/contractBundleRef`、nested operation/attempt ID drift、既有七项handle digest与binding/prepared claim mismatch。逐项断言stable reconciliation triple、inspect=1、mutation/后继=0、无handle且不抛/泄漏raw `TypeError`；另必须用accepted真实producer BindingV1直接覆盖ready与restart，显式令nested snapshot operation/attempt revision与inspect live revision不同并断言仍成功、handle使用live refs；再覆盖optional `run` absent/present与optional `outputSemanticValidator` absent/present四种合法组合，结果逐字段相等且frozen，同时断言returned handle不含`commandFingerprint/functionResources/contractResources`。
- `run-product-function-prepared-attempt-seize.test.ts`必须通过真实新增Function adapter调用Model owner validator；新增foreign success `request=null/{}/accessor/throwing Proxy/revoked Proxy/descriptor-invariant-violating Proxy`及unknown key/body-digest drift。digest必须用两个独立case分别钉住两条等式：A=`adapterResult.bodyDigest !== foreign result.requestBodyDigest === durable peek.requestBodyDigest`，其中wire request对自己的body/digest内部自洽；B=`adapterResult.bodyDigest === foreign result.requestBodyDigest !== durable peek.requestBodyDigest`。逐项断言stable reconciliation triple、prepare=1、validator=1、providerEffect/execute/network/后继=0且不抛/泄漏raw `TypeError`；pre-success invalid/error断言validator=0。合法request仍owned/frozen、bytes/digest与intentProfile receiver/count不变，adapter `validate` original receiver且count=1。另用fake malformed adapter envelope覆盖extra/missing/symbol/accessor/throwing与`status/bodyDigest`非法，证明core只验证窄envelope、稳定reconcile且绝不重读opaque `value`内部。
- `prepare-core.test.ts`与`prepare-core-bytes.test.ts`分别直接覆盖三个byte字段的`SharedArrayBuffer`-backed `Uint8Array`、spoofed cross-shape、accessor、throwing Proxy、revoked Proxy与descriptor-invariant-violating Proxy拒绝，以及ordinary buffer owned-copy；三种Proxy形态在每个适用byte-view decoder边界至少有一个direct case。逐项断言稳定`FUNCTION_PREPARE_INPUT_INVALID`且不抛/泄漏raw `TypeError`，无成功bytes/preimage/fingerprint；合法调用后mutate source不改变已返回core bytes/fingerprint，合法fixture preimage不变。
- `run-product-function-prompt-fact.test.ts`直接证明fact success/error mapping、same fact deterministic digest与frozen preimage；`run-product-function-prompt-receipt.test.ts`证明receipt/preimage无回归。不得只靠full suite间接覆盖本diagnostic。
- `function-core-boundary.test.ts`当前baseline mutant已有独立失败证据（foreign `admin/core`漏判使expected 3只得2）；本WO必须让Function core对`../../../admin/core/domain/errors.js`与任意其他foreign module core edge fail closed，同时允许Function adapter→`model/core/index.ts`这一条依赖倒置边。新增Result/Port两项declaration必须都由core index exact named type投影，新增adapter必须进入`ADAPTERS/TARGETS`，production Function core→Model edge仍为0。原三个registry adapter继续由`REGISTRY_ADAPTERS`单独接受ExactRef/`Object.isFrozen`断言；new wire validator只接受owner-import/no-second-decoder专属断言。其source checker先要求`parseDiagnostics=[]`，再运行canonical pass与至少以下逐个reject mutants，并让每个mutant也过同一direct-strict compile以证明不是靠语法/类型错误碰巧失败：owner call optional chain、任一`Object.freeze` optional chain、validate/factory generic parameter、任一freeze call type argument、owner import attributes/assert clause、`ImportTypeNode`；rev9已经证明的nested function/class、unreachable/conditional/early return、alias、额外import/export/ImportEquals、dynamic import、direct/aliased require/createRequire、arguments/eval矩阵继续保留。
- 既有Function full suite全绿；合法success/error object key、frozen状态、refs、bytes/digests、dependency payload/receiver/count保持。
- response loss/restart/idempotency/concurrency语义：本WO不新增状态或I/O，N/A于新机制；existing相关tests必须无回归。若修正触及existing recovery branch，必须由对应direct test证明结果/call count不变。
- safety：不新增secret/body/path/error context；source oracle只证明type/topology，产品行为仍由behavior tests证明。

## 7. 验收

风险A：本WO跨public→core真实consumer链、foreign Session/Model response trust boundary、shared-memory ownership与prepared-attempt control flow，并显式改变非法输入结果。revision 10 review曾`ACCEPT 0/0/0`，但实现自检发现其BindingV1闭集与accepted producer冲突，因此revision 11必须重新通过fresh scoped A级Contract review后才可恢复实现。实现后还须另用fresh scoped A级 reviewer读取WO、scoped diff、adversarial/focused/full/direct-strict/static/API结果，Blocker/P1=`0/0`；P2只记录later，不扩范围。

DoD：§7全部green；diff只在§4的14 source+14 tests；forbidden oracle零命中且existing compiler double cast已由typed explicit projection移除；29→0且new diagnostics=0；public/package/API无diff、core index只多compiled-binding verifier runtime与Result/Port两个internal named type export；Function core→Model import为0、唯一Function adapter→Model owner validator named import恰为1，foreign core topology mutant由2/3恢复3/3；合法runtime behavior/digest与既有dependency call-count不变，compiled-binding verifier、其内部compiler及新增wire validator按§3计数，三个accepted producer内部字段required且canonical-valid但不进入handle，三项非法边界按§3 fail closed。以上均已通过focused `208/208`、ITEM-05 full `1832/1832`、两个direct strict、forbidden/assertion、architecture、write-owner、API、docs与fresh implementation re-review证明；`WO-ITEM-27-013`可关闭本项direct-strict blocker，`WO-ITEM-05-021`可关闭`BLOCK-05-021-STRICT-01`，但各自其他前置仍独立生效。

GOAL、roadmap与ITEM-27状态文件均归协调者且不在writer允许范围；协调者已同步accepted状态与后继剩余blocker。local checkpoint只精确包含本WO验收范围，不夹带Model/AppData未accepted实现。

### 可直接运行的验证命令

focused：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-outcome.test.ts packages/sdk/test/item-05/run-function.test.ts packages/sdk/test/item-05/run-product-function-begin.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-admit.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-bound.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts packages/sdk/test/item-05/prepare-binding-compile.test.ts packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts packages/sdk/test/item-05/prepare-core.test.ts packages/sdk/test/item-05/prepare-core-bytes.test.ts packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts packages/sdk/test/item-05/run-product-function-prompt-fact.test.ts packages/sdk/test/item-05/function-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
```

ITEM-05 full：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 --maxWorkers=1 --fileParallelism=false
```

真实consumer direct strict（baseline=29，DoD=0）：

```bash
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/app-data/adapters/secure-record-commit-service.ts
```

新增production adapter direct strict（实现后DoD=0；独立root，不能由Vitest transpile冒充）：

```bash
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/function/adapters/provider-wire-request-validation.ts
```

forbidden source oracle（14 source+14 tests全部必须零命中；不是“只禁新增”）：

```bash
if rg -n '@ts-(ignore|expect-error|nocheck)|\bany\b|\bas unknown as\b|\bas PreparedProductFunctionRunV1\b' packages/sdk/src/function/core/application/prepare-product-function-outcome.ts packages/sdk/src/function/core/application/run-function.ts packages/sdk/src/function/core/application/run-product-function-begin.ts packages/sdk/src/function/core/application/run-product-function-prepared-attempt-admit.ts packages/sdk/src/function/core/application/run-product-function-prepared-attempt-attest.ts packages/sdk/src/function/core/application/run-product-function-prepared-attempt-bound.ts packages/sdk/src/function/core/application/run-product-function-prepared-attempt-seize.ts packages/sdk/src/function/core/domain/prepare-binding-compile.ts packages/sdk/src/function/core/domain/prepare-binding-model-resolution.ts packages/sdk/src/function/core/domain/prepare-core.ts packages/sdk/src/function/core/domain/prompt-intent-receipt.ts packages/sdk/src/function/core/ports/run-prepared-attempt-dependencies.ts packages/sdk/src/function/adapters/provider-wire-request-validation.ts packages/sdk/src/function/core/index.ts packages/sdk/test/item-05/prepare-product-function-outcome.test.ts packages/sdk/test/item-05/run-function.test.ts packages/sdk/test/item-05/run-product-function-begin.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-admit.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-bound.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts packages/sdk/test/item-05/prepare-binding-compile.test.ts packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts packages/sdk/test/item-05/prepare-core.test.ts packages/sdk/test/item-05/prepare-core-bytes.test.ts packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts packages/sdk/test/item-05/run-product-function-prompt-fact.test.ts packages/sdk/test/item-05/function-core-boundary.test.ts; then exit 1; fi
node - <<'NODE'
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const ts = require("typescript");
const files = `
packages/sdk/src/function/core/application/prepare-product-function-outcome.ts
packages/sdk/src/function/core/application/run-function.ts
packages/sdk/src/function/core/application/run-product-function-begin.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-admit.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-attest.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-bound.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-seize.ts
packages/sdk/src/function/core/domain/prepare-binding-compile.ts
packages/sdk/src/function/core/domain/prepare-binding-model-resolution.ts
packages/sdk/src/function/core/domain/prepare-core.ts
packages/sdk/src/function/core/domain/prompt-intent-receipt.ts
packages/sdk/src/function/core/ports/run-prepared-attempt-dependencies.ts
packages/sdk/src/function/adapters/provider-wire-request-validation.ts
packages/sdk/src/function/core/index.ts
packages/sdk/test/item-05/function-core-boundary.test.ts
`.trim().split("\n");

function collectAssertions(path, sourceText) {
  const source = ts.createSourceFile(path, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const counts = new Map();
  function visit(node) {
    const isTypeAssertion = ts.isAsExpression(node) || ts.isTypeAssertionExpression(node);
    const isNonNullAssertion = ts.isNonNullExpression(node);
    const isDefiniteAssignmentAssertion =
      node.exclamationToken?.kind === ts.SyntaxKind.ExclamationToken;
    const isAllowedConst = ts.isAsExpression(node) && node.type.getText(source) === "const";
    if ((isTypeAssertion || isNonNullAssertion || isDefiniteAssignmentAssertion) && !isAllowedConst) {
      const form = isDefiniteAssignmentAssertion ? "DefiniteAssignment" : ts.SyntaxKind[node.kind];
      const key = `${form}:${node.getText(source)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return counts;
}

const added = [];
for (const path of files) {
  const baselineText = path === "packages/sdk/src/function/adapters/provider-wire-request-validation.ts"
    ? ""
    : execFileSync("git", ["show", `HEAD:${path}`], { encoding: "utf8" });
  const baseline = collectAssertions(path, baselineText);
  const current = collectAssertions(path, fs.readFileSync(path, "utf8"));
  for (const [assertion, count] of current) {
    const excess = count - (baseline.get(assertion) ?? 0);
    if (excess > 0) added.push(`${path}: ${excess} new ${assertion}`);
  }
}
if (added.length > 0) {
  console.error(added.join("\n"));
  process.exit(1);
}
NODE
```

allowlist外diff gate（在022的clean/fresh writer checkout运行；任何输出都失败，不能把共享工作树foreign diff默认为本WO）：

```bash
node - <<'NODE'
const { execFileSync } = require("node:child_process");
const allowed = new Set(`
packages/sdk/src/function/core/application/prepare-product-function-outcome.ts
packages/sdk/src/function/core/application/run-function.ts
packages/sdk/src/function/core/application/run-product-function-begin.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-admit.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-attest.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-bound.ts
packages/sdk/src/function/core/application/run-product-function-prepared-attempt-seize.ts
packages/sdk/src/function/core/domain/prepare-binding-compile.ts
packages/sdk/src/function/core/domain/prepare-binding-model-resolution.ts
packages/sdk/src/function/core/domain/prepare-core.ts
packages/sdk/src/function/core/domain/prompt-intent-receipt.ts
packages/sdk/src/function/core/ports/run-prepared-attempt-dependencies.ts
packages/sdk/src/function/adapters/provider-wire-request-validation.ts
packages/sdk/src/function/core/index.ts
packages/sdk/test/item-05/prepare-product-function-outcome.test.ts
packages/sdk/test/item-05/run-function.test.ts
packages/sdk/test/item-05/run-product-function-begin.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-admit.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-bound.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts
packages/sdk/test/item-05/prepare-binding-compile.test.ts
packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts
packages/sdk/test/item-05/prepare-core.test.ts
packages/sdk/test/item-05/prepare-core-bytes.test.ts
packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts
packages/sdk/test/item-05/run-product-function-prompt-fact.test.ts
packages/sdk/test/item-05/function-core-boundary.test.ts
`.trim().split("\n"));
const lines = (args) => execFileSync("git", args, { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const changed = new Set([...lines(["diff", "--name-only", "HEAD", "--"]), ...lines(["ls-files", "--others", "--exclude-standard"])]);
const outside = [...changed].filter((path) => !allowed.has(path));
if (outside.length) { console.error(outside.join("\n")); process.exit(1); }
NODE
```

static/API/docs/diff：

```bash
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check HEAD --
if rg -n 'model/core' packages/sdk/src/function/core; then exit 1; fi
node - <<'NODE'
const fs = require("node:fs");
const ts = require("typescript");
const path = "packages/sdk/src/function/adapters/provider-wire-request-validation.ts";
if (!fs.existsSync(path)) throw new Error(`missing required adapter: ${path}`);
const source = ts.createSourceFile(path, fs.readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
if (source.parseDiagnostics.length !== 0) throw new Error("adapter source must parse without diagnostics");
if (source.statements.length !== 4) throw new Error("adapter must contain exactly four top-level statements");
const [ownerImport, portImport, validateFunction, factory] = source.statements;
function exactNamedImport(node, moduleName, typeOnly, expectedNames) {
  if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier) ||
      node.moduleSpecifier.text !== moduleName || !node.importClause ||
      node.importClause.isTypeOnly !== typeOnly || node.importClause.name ||
      !node.importClause.namedBindings || !ts.isNamedImports(node.importClause.namedBindings) ||
      node.attributes || node.assertClause) return false;
  const elements = node.importClause.namedBindings.elements;
  return elements.length === expectedNames.length && elements.every((element, index) =>
    !element.isTypeOnly && !element.propertyName && element.name.text === expectedNames[index]);
}
if (!exactNamedImport(ownerImport, "../../model/core/index.js", false, ["validateProviderWireRequest"])) {
  throw new Error("statement 1 must be the sole exact Model owner value import");
}
if (!exactNamedImport(portImport, "../core/ports/run-prepared-attempt-dependencies.js", true, [
  "RunPreparedAttemptProviderWireRequestValidationResultV1",
  "RunPreparedAttemptProviderWireRequestValidationDependencyPort",
])) throw new Error("statement 2 must be the sole exact Function Port type import");
let hasImportType = false;
function scanTypeMetadata(node) {
  if (ts.isImportTypeNode(node)) hasImportType = true;
  ts.forEachChild(node, scanTypeMetadata);
}
scanTypeMetadata(source);
if (hasImportType) throw new Error("ImportTypeNode is forbidden in the tiny adapter");
function exactOwnerReturnType(node) {
  if (!ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName) ||
      node.typeName.text !== "ReturnType" || node.typeArguments?.length !== 1) return false;
  const argument = node.typeArguments[0];
  return ts.isTypeQueryNode(argument) && ts.isIdentifier(argument.exprName) &&
    argument.exprName.text === "validateProviderWireRequest" && !argument.typeArguments;
}
function exactValueCarrierType(node, name) {
  return !!node && ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) &&
    node.typeName.text === name && node.typeArguments?.length === 1 &&
    exactOwnerReturnType(node.typeArguments[0]);
}
if (!ts.isFunctionDeclaration(validateFunction) || validateFunction.modifiers?.length ||
    validateFunction.typeParameters?.length || validateFunction.asteriskToken ||
    !validateFunction.name || validateFunction.name.text !== "validate" ||
    validateFunction.parameters.length !== 1 || !validateFunction.body ||
    !exactValueCarrierType(validateFunction.type, "RunPreparedAttemptProviderWireRequestValidationResultV1")) {
  throw new Error("statement 3 must be the exact non-export validate function");
}
const parameter = validateFunction.parameters[0];
if (!ts.isIdentifier(parameter.name) || parameter.name.text !== "input" || parameter.dotDotDotToken ||
    parameter.questionToken || parameter.initializer || !parameter.type ||
    parameter.type.kind !== ts.SyntaxKind.UnknownKeyword) throw new Error("validate must accept only input: unknown");
if (validateFunction.body.statements.length !== 1 || !ts.isTryStatement(validateFunction.body.statements[0])) {
  throw new Error("validate body must be the sole exact try/catch");
}
const tryStatement = validateFunction.body.statements[0];
if (!tryStatement.catchClause || tryStatement.catchClause.variableDeclaration || tryStatement.finallyBlock ||
    tryStatement.tryBlock.statements.length !== 2 || tryStatement.catchClause.block.statements.length !== 1) {
  throw new Error("validate try/catch shape drift");
}
const [valueStatement, successReturn] = tryStatement.tryBlock.statements;
if (!ts.isVariableStatement(valueStatement) ||
    (valueStatement.declarationList.flags & ts.NodeFlags.Const) === 0 ||
    valueStatement.declarationList.declarations.length !== 1) throw new Error("expected sole const value declaration");
const valueDeclaration = valueStatement.declarationList.declarations[0];
if (!ts.isIdentifier(valueDeclaration.name) || valueDeclaration.name.text !== "value" ||
    valueDeclaration.type || !valueDeclaration.initializer || !ts.isCallExpression(valueDeclaration.initializer) ||
    valueDeclaration.initializer.questionDotToken || valueDeclaration.initializer.typeArguments?.length ||
    !ts.isIdentifier(valueDeclaration.initializer.expression) ||
    valueDeclaration.initializer.expression.text !== "validateProviderWireRequest" ||
    valueDeclaration.initializer.arguments.length !== 1 ||
    !ts.isIdentifier(valueDeclaration.initializer.arguments[0]) ||
    valueDeclaration.initializer.arguments[0].text !== "input") {
  throw new Error("owner validator must be the sole raw-input consumer");
}
function frozenObjectReturn(statement, expectedKeys) {
  if (!ts.isReturnStatement(statement) || !statement.expression || !ts.isCallExpression(statement.expression)) return undefined;
  const call = statement.expression;
  if (call.questionDotToken || call.typeArguments?.length ||
      !ts.isPropertyAccessExpression(call.expression) || call.expression.questionDotToken ||
      !ts.isIdentifier(call.expression.expression) ||
      call.expression.expression.text !== "Object" || call.expression.name.text !== "freeze" ||
      call.arguments.length !== 1 || !ts.isObjectLiteralExpression(call.arguments[0])) return undefined;
  const properties = call.arguments[0].properties;
  const keys = properties.map((property) => ts.isShorthandPropertyAssignment(property)
    ? property.name.text
    : ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) ? property.name.text : undefined);
  if (keys.length !== expectedKeys.length || keys.some((key, index) => key !== expectedKeys[index])) return undefined;
  return properties;
}
function exactConstStatus(property, expected) {
  if (!ts.isPropertyAssignment(property)) return false;
  const expression = property.initializer;
  return ts.isAsExpression(expression) && ts.isStringLiteral(expression.expression) &&
    expression.expression.text === expected && expression.type.getText(source) === "const";
}
const successProperties = frozenObjectReturn(successReturn, ["status", "value", "bodyDigest"]);
if (!successProperties || !exactConstStatus(successProperties[0], "ok") ||
    !ts.isShorthandPropertyAssignment(successProperties[1]) || successProperties[1].name.text !== "value" ||
    !ts.isPropertyAssignment(successProperties[2]) ||
    successProperties[2].initializer.getText(source) !== "value.bodyDigest") {
  throw new Error("success envelope must be the exact frozen owner result projection");
}
const failureProperties = frozenObjectReturn(tryStatement.catchClause.block.statements[0], ["status"]);
if (!failureProperties || !exactConstStatus(failureProperties[0], "error")) {
  throw new Error("catch must directly return the exact frozen error envelope");
}
if (!ts.isFunctionDeclaration(factory) || factory.typeParameters?.length || factory.asteriskToken ||
    !factory.name ||
    factory.name.text !== "createProviderWireRequestValidationAdapterV1" ||
    factory.parameters.length !== 0 || !factory.body || factory.body.statements.length !== 1 ||
    !exactValueCarrierType(factory.type, "RunPreparedAttemptProviderWireRequestValidationDependencyPort") ||
    !factory.modifiers || factory.modifiers.length !== 1 ||
    factory.modifiers[0].kind !== ts.SyntaxKind.ExportKeyword) {
  throw new Error("statement 4 must be the exact exported zero-argument factory");
}
const factoryProperties = frozenObjectReturn(factory.body.statements[0], ["validate"]);
if (!factoryProperties || !ts.isShorthandPropertyAssignment(factoryProperties[0]) ||
    factoryProperties[0].name.text !== "validate") {
  throw new Error("factory must directly expose only the top-level validate function");
}
NODE
```

## 8. 失败与恢复

本纠偏不新增持久化、I/O、retry或自动重放。任何 foreign decode、owner validation、digest绑定或byte ownership失败都在进入后继dependency前同步fail closed；调用方按既有稳定错误执行 `reconcile` 或 `fix_input`。并发适用性限于owned copy与不别名caller buffer：调用返回后修改原始bytes不得改变既有结果。writer若发现必须修改public Contract、非allowlist owner、合法状态机或错误优先级，必须停止并回到Contract设计，不能用shim、cast或第二decoder恢复表面通过。

## 9. 开工顺序

revision 11已按exact allowlist完成并`done/accepted`。实现期间diagnostic owner保持§2所列10个existing source，实际改动为14 source + 6个已授权tests；没有扩大allowlist、修改public/package/API或清理其他strict debt。首轮fresh implementation review发现spoofable `instanceof Uint8Array`/shadowable `.buffer` P1后，修正为TypedArray/ArrayBuffer intrinsic brand、backing、offset与length校验并owned-copy，补SharedArrayBuffer own-buffer shadow、prototype spoof与Proxy invariant对抗用例；fresh re-review=`ACCEPT 0/0/0`。
