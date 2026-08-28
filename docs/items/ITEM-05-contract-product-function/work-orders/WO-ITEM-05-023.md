# WO-ITEM-05-023 Output Contract schema owner use case

> 当前 M2 Function↔Model SCC 的最小 owner correction：把 exact Contract get、output direction relation 与唯一 schema compiler 收回 Function core，令 Model 后续只消费一个冻结 internal use case。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-05` / `ACT-ITEM-05-023` / `CTR-ITEM-05-180` / `BEH-ITEM-05-025` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `Function internal owner use case ready for Model consumption` |
| 已满足前置 | `WO-ITEM-05-001/004/016/022`均`done/accepted`；actual `ContractAdminServiceV1.get`、direction Contract、唯一compiler、Function core index/boundary baseline已稳定 |
| 直接后继 | `WO-ITEM-03-029` revision 28；其accepted后继续解锁`WO-ITEM-05-021` |
| 迁移分类 | `全新内部 owner correction`；复用accepted Function source；Adeptify vendor copy=`0` |

## 1. 功能与目标

当前`model/adapters/m2-model-call-schema-resolution.ts`直接import Function的`ContractAdminServiceV1`与`compileContractDefinitionV1`，自己读取Contract snapshot、闸direction并编译。与此同时05-022的Function wire adapter又合法消费Model owner validator，形成Function↔Model生产依赖SCC。架构要求跨领域只经owner冻结internal use-case interface；Model不能继续持有Function compiler、Admin reader或第二套schema判断。

完成后，Function core提供`OutputContractSchemaResolverV1`：trusted composition authority传actual Contract Admin service；factory closed校验accepted五方法shape并捕获get+original receiver。resolver对exact output Contract单次get，先闸output direction，再从本source direct调用Function Domain唯一compiler implementation owner并返回closed result/error。accepted Admin get内部可为验证调用同一compiler，不计入resolver direct invocation。`WO-ITEM-03-029` revision 28经zero Function-module import的unknown object injection调用这个use case，Model resolver DTO、Model/Function状态机、public surface和05-022 wire adapter保持不变。

本WO不实现03-029 consumer改动，不修改Model、public、package、composition、API baseline、Contract compiler或Admin service。它只交付紧邻生产消费者所需的Function owner半边，不能据此宣称M2 composed/public。

## 2. 必要背景与系统边界

本切片属于`function/core/application`，owner是ITEM-05。允许依赖只有Kernel checked ExactRef与Function core既有`contract-admin`/`contract` owner；禁止import Model、adapter/public/testing/composition、repository或Host。

本WO只交付Function owner的internal Application use case及其core index投影，不拥有composition provenance、Model consumer、05-022 wire adapter、public facade或任何状态机。actual service provenance由后继trusted composition authority保证；JavaScript runtime只验证accepted exact service shape，不能由结构证明actual identity。`ContractAdminServiceV1.get`、Contract direction relation与`compileContractDefinitionV1`均已accepted；本切片只是把它们按owner顺序组合为一个窄边界，不重定义或重复decode既有Contract。

## 3. 架构位置与调用链

```text
01-026 trusted composition authority（后继integration）构造actual Function resolver
→ object inject到03-029 rev28 Model schema adapter（Function-module imports=0）
→ Model-local unknown one-method shape捕获resolve + original receiver
→ Function core index actual resolver object
→ createOutputContractSchemaResolverV1 captured ContractAdminServiceV1.get + original receiver（exact once）
→ output direction relation gate
→ resolver direct compileContractDefinitionV1（happy=1 / direction mismatch=0）
→ closed Function-owned resolution / safe error
→ unchanged M2StructuredOutputContractResolutionResultV1
```

Dependency DAG固定为：

```text
05-001/004/016 + 05-022 accepted
→ 05-023 ready/ready → done/accepted
→ 03-029 revision 28 implementation/review
→ 05-021 Function source
```

05-023与03-029不得并行写：后者必须在本WO accepted object Contract上消费。当前03-029 rev27仍有production环；05-023只证明new Function source singleton与Function core→Model=`0`，全production SCC=`0`由rev28负责。05-022已accepted，其wire adapter/source/test不得被本WO修改。

## 4. 技术逻辑

实现必须先在factory边界closed校验root exact`schemaVersion,contracts`，再校验service own-data exact`create,update,delete,get,list`且均function；该shape gate不证明actual provenance。factory只捕获direct own-data `get`与original receiver。每次resolve closed校验exact output ref，恰调用一次captured accepted get，消费其typed detached snapshot/error Contract，只做same-ref/active/direction与compiler output fingerprint relation。output gate通过后resolver自身direct调用compiler一次；direction mismatch direct=0。所有失败都以code/recovery固定配对的四分支discriminated union归一化，不允许partial result、retry、cache或第二reader/compiler。

writer必须先实现并用focused test证明Application use case，再从`function/core/index.ts`作exact named export，最后扩展既有boundary test验证new source singleton、Function core→Model=`0`、05-022 unchanged与public零投影。不得在023中断言全production SCC已清零，不得先改03-029或用Model adapter临时接口反向塑造本Contract。

## 5. Contract

### CTR-ITEM-05-180

**Surface：** `function/core/application/resolve-output-contract-schema.ts`定义`OutputContractSchemaResolverV1`与`createOutputContractSchemaResolverV1`；只经`function/core/index.ts`作internal exact named export，不进入public/package/API surface。

**输入 / 输出：** trusted composition authority输入actual service；factory runtime输入仍exact `{schemaVersion:1,contracts:ContractAdminServiceV1}`且service own-data exact五方法均为function。resolve输入exact `{schemaVersion:1,outputContract:ExactRef<"contract">}`；每次调用在单次accepted get与output gate后返回fresh frozen `{schemaVersion,outputContract,compiledSchema,schemaFingerprint,definitionFingerprint}`，所有字段绑定同一typed owner snapshot。

**稳定错误：** 四分支discriminated union固定`OUTPUT_CONTRACT_RESOLVER_INVALID / recompose_runtime`、`OUTPUT_CONTRACT_INPUT_INVALID / fix_input`、`OUTPUT_CONTRACT_STALE / refresh_ref`、`OUTPUT_CONTRACT_RELATION_MISMATCH / reconcile`；code/recovery不可交叉，全部`retry="never"`且无raw cause/body泄漏。

**Mock / 消费方：** Mock只证明factory/input closed decode、original receiver、resolver direct call count与错误闭集；actual memory Contract Admin service证明accepted owner integration但provenance仍由composition authority保证。唯一直接消费者是`WO-ITEM-03-029` revision 28 Model schema adapter：其Function module import必须为0，只经本地unknown单方法object调用本use case，不得持有Admin get、compiler或第二reader。

**版本：** internal V1；public/Port/wire/state machine/05-022均不变。revision 3只修正验收命令分层，不改变runtime Contract。任何字段、错误、控制顺序、owner或consumer seam变化必须先修订CTR-180与本WO。

唯一production source：

```text
packages/sdk/src/function/core/application/resolve-output-contract-schema.ts
```

source exact exports：

```ts
export type OutputContractSchemaResolutionErrorCodeV1 =
  | "OUTPUT_CONTRACT_RESOLVER_INVALID"
  | "OUTPUT_CONTRACT_INPUT_INVALID"
  | "OUTPUT_CONTRACT_STALE"
  | "OUTPUT_CONTRACT_RELATION_MISMATCH";

export type OutputContractSchemaResolutionErrorV1 =
  | (Error & Readonly<{
      code: "OUTPUT_CONTRACT_RESOLVER_INVALID";
      retry: "never";
      recovery: "recompose_runtime";
    }>)
  | (Error & Readonly<{
      code: "OUTPUT_CONTRACT_INPUT_INVALID";
      retry: "never";
      recovery: "fix_input";
    }>)
  | (Error & Readonly<{
      code: "OUTPUT_CONTRACT_STALE";
      retry: "never";
      recovery: "refresh_ref";
    }>)
  | (Error & Readonly<{
      code: "OUTPUT_CONTRACT_RELATION_MISMATCH";
      retry: "never";
      recovery: "reconcile";
    }>);

export interface OutputContractSchemaResolutionInputV1 {
  readonly schemaVersion: 1;
  readonly outputContract: ExactRef<"contract">;
}

export interface OutputContractSchemaResolutionV1 {
  readonly schemaVersion: 1;
  readonly outputContract: ExactRef<"contract">;
  readonly compiledSchema: CompiledJsonSchemaV1;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly definitionFingerprint: `sha256:${string}`;
}

export interface OutputContractSchemaResolverV1 {
  resolve(input: OutputContractSchemaResolutionInputV1):
    Promise<OutputContractSchemaResolutionV1>;
}

export declare function createOutputContractSchemaResolverV1(input: Readonly<{
  schemaVersion: 1;
  contracts: ContractAdminServiceV1;
}>): OutputContractSchemaResolverV1;
```

Trusted composition authority负责actual service provenance；factory的runtime结构校验不证明identity。Runtime仍须把factory与resolve参数当unknown做closed own-enumerable data validation；上面是typed owner surface，不授权cast或跳过validation。Factory root exact keys=`schemaVersion,contracts`；`contracts`own-data exact keys=`create,update,delete,get,list`且每项均为function。factory只捕获direct own-data `get` function与original service receiver，运行时不调用其余四方法。禁止factory接收get-only `Pick<...,"get">`、compiler、repository、snapshot reader或callback injection。

resolve input exact keys=`schemaVersion,outputContract`。Function只用Kernel checked decoder形成fresh frozen Contract ref；invalid在owner get前失败。合法输入以`Reflect.apply(capturedGet, originalReceiver, [outputContract])`语义调用一次，不bind、不在await后重读service/get、不latest/cache/retry。

Owner get success已经是accepted typed detached snapshot，coded/unknown throw也已有accepted dependency Contract；本use case不复制Admin closed snapshot/error reader。它只核对same exact ref、active state、direction与compiler output fingerprints relation。控制顺序硬冻结：

1. exact input/Contract ref；
2. captured get恰一次；
3. active/same-ref/Contract relation；
4. `snapshot.definition.direction === "output"`；
5. resolver source direct `compileContractDefinitionV1(snapshot.definition)`恰一次；
6. compiled Contract id、schema/limits/definition fingerprints逐字绑定snapshot；
7. fresh frozen五键success。

方向为input时resolver direct compiler invocation=`0`；happy时resolver direct invocation=`1`。accepted Admin get内部会为验证调用同一compiler，故不约束whole-chain总次数；“唯一compiler”仅表示Function Domain implementation owner唯一。compiler output已由该owner detached/frozen，禁止再走`validateCompiledJsonSchemaOutputV1`、第二keyword reader或canonicalizer。success不得返回definition、limits、snapshot、Admin error或compiler raw error。

错误exact映射：

| 场景 | Function error |
|---|---|
| factory/root或service exact五方法shape malformed | `OUTPUT_CONTRACT_RESOLVER_INVALID / never / recompose_runtime` |
| resolve wrapper/ref malformed | `OUTPUT_CONTRACT_INPUT_INVALID / never / fix_input` |
| owner get `CONTRACT_NOT_FOUND`或`CONTRACT_REVISION_CONFLICT` | `OUTPUT_CONTRACT_STALE / never / refresh_ref` |
| input direction、accepted get unknown throw、same-ref/active/compile/fingerprint relation drift | `OUTPUT_CONTRACT_RELATION_MISMATCH / never / reconcile` |

四个Error variant各自把code与唯一recovery锁死，非法组合在type与runtime构造上均不可表示。Error object own enumerable fields只含`code,retry,recovery`；message exact等于code，stack/cause/raw schema/definition/ref body均不跨边界。任何failure无partial success、无第二get或resolver direct compiler重试。

## 6. 行为与边界

### 6.1 03-029 revision 28 consumer seam

本WO不改ITEM-03文档/代码，但直接后继必须按以下输入消费，不能重新设计：

- `createM2StructuredOutputContractResolverV1`不再接受`contracts`。Model adapter对Function module的static value import、`import type`、export-from、TypeScript `importType`与dynamic import全部必须为0；`rf-gate`的`parsedSpecifiers`会把所有import计入，不能用type-only import规避。
- Model本地只定义接收`unknown`的一方法object结构，closed校验direct own-data`resolve` function并捕获method+original receiver。01-026 trusted composition构造actual Function resolver并以object注入Model factory；rev28建议唯一key=`outputContractSchemas`，最终exact factory key由03-029 revision 28冻结。不得出现Function type name、compiler/get injection或Function deep import。
- 对existing exact`{schemaVersion:1,outputContract}`恰调用Function resolve一次；success按值fresh-copy/freeze成既有五键M2 result，M2 Port/DTO/状态机/错误stage不变。
- `OUTPUT_CONTRACT_STALE`唯一映射existing`MODEL_INPUT_RESOURCE_STALE`；其他Function owner error在owner-confirmed Operation/Attempt pair后仍映射existing`reconciliation_required/input`，Provider prepare/credential/authority/network=0。
- Model adapter删除`ContractAdminServiceV1`、`compileContractDefinitionV1`与Contract snapshot/schema reader import/implementation；禁止compiler injection、repository/latest、fingerprint→schema、第二validator或definition copy。由于zero Function import，跨域连接只存在于composition object graph，不进入source dependency graph。
- 05-023只证明Function core→Model=0与新Function source singleton SCC；03-029 rev27当前production SCC仍存在。Model adapter zero Function import、Model get/compiler/schema reader=0及整个production graph multi-node SCC=0由03-029 rev28实现与验收。

### 6.2 实现 allowlist 与禁止范围

未来writer只可修改exact四个文件：

```text
packages/sdk/src/function/core/application/resolve-output-contract-schema.ts
packages/sdk/src/function/core/index.ts
packages/sdk/test/item-05/resolve-output-contract-schema.test.ts
packages/sdk/test/item-05/function-core-boundary.test.ts
```

`function/core/index.ts`只增加本页六个internal named exports；禁止export-star、public/package/API projection。`function-core-boundary.test.ts`只登记新Application source、核对index exact exports、allowed imports、new source singleton SCC、Function core→Model=0、resolver direct compiler invocation与无public projection；不得断言当前全production SCC=0，也不得改变05-022 tiny wire adapter predicate、mutants、direct-strict flags或既有expected exports/edges之外的产品事实。该test为AST/graph oracle，必须保留accepted predicate/mutant所需的foreign path与validator fixture字面量；revision 3禁止用production dependency rg扫描它并把必要fixture文字误报为真实import。

禁止修改Model、Function public/adapters/Domain/Admin/compiler、package/API baseline、composition、architecture scanner、GOAL/roadmap、ITEM-03或05-022 source/tests。禁止`any`、double cast、ignore、dynamic import/require、dependency reflection、second decoder/compiler、cache/ledger或新增fixture case router。

## 7. 验收

### 7.1 验收矩阵

- Happy：trusted test composition用actual `createContractAdminServiceV1`+repository创建active output Contract；resolver exact get=1，resolver source direct compiler=1，result与owner compiler逐字段相同并frozen。此integration证明accepted owner path，不把runtime shape gate表述为provenance proof，也不约束Admin get内部compiler调用次数。
- Factory/receiver：root与service exact own-data keys；五方法均function。完整ContractAdminService double用receiver-owned sentinel证明captured original receiver；factory后替换外部引用不改变captured method/receiver。extra/symbol/accessor/inherited/throwing/revoked/descriptor-violating Proxy/non-function形状在get前稳定resolver-invalid且getter invocation=0。
- Direction：active input Contract即使其schema/fingerprints自洽也get=1、resolver direct compiler=0，返回relation mismatch；accepted get内部验证性compiler不计入该数字。
- Input/dependency：resolve input的missing/extra/symbol/accessor/inherited/throwing/revoked/descriptor-violating Proxy与foreign/malformed ref在get前稳定input-invalid。accepted get的coded stale与unknown throw按冻结映射；typed snapshot只测试same-ref/active/direction/compiler-output fingerprint relation，且不复制第二owner decoder。
- Discriminated errors：四variant逐一证明exact code/recovery/retry，非法code/recovery组合不通过typecheck且runtime constructor无入口；无raw body/cause与partial result。
- Unique compiler owner：source AST与mutant证明direction gate先于resolver source唯一direct compiler call，factory无compiler参数/import alias/second compiler/provenance validator；“唯一”不表示whole-chain总调用次数。
- Repeat/concurrency/restart：same exact ref重复、并发与new resolver instance各自single get，结果byte-equivalent且无shared mutable alias；本slice无persistent recovery、Clock、random、network或retry。
- Topology/API：new source经core index exact named投影、public/package/API不变；Function core→Model=0，new source singleton SCC。当前03-029 rev27 production SCC不作为023失败；全production multi-node SCC=0移交03-029 rev28。
- 05-022 regression：wire adapter exact四语句、seize三方digest、compiled-binding/byte gates及其focused tests逐字保持；本WO diff中这些source/test为0。
- Static gate ownership：通用`@ts-*`/`any`/double-cast regex扫exact four；真实Model/Function public import只扫new source+core index，second validator/compiler/injection符号只扫new source。boundary test只由AST parsed imports、graph与05-022 expected assertions裁决，不禁止其必要fixture literals。三层证据均必须通过，不能以拆门放宽production禁令。

Mock只证明use-case Contract、shape/input hostile validation、receiver/direct call count与错误闭集，不证明actual provenance、Host或Store。I/O parity只适用于trusted test composition中actual Contract Admin service的memory repository integration；本slice无Host。durable restart N/A：resolver不拥有持久化，重启证据是new service/resolver对同一repository snapshot重算相同结果。

### 7.2 可直接运行的验证命令

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/resolve-output-contract-schema.test.ts packages/sdk/test/item-05/function-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-outcome.test.ts packages/sdk/test/item-05/run-function.test.ts packages/sdk/test/item-05/run-product-function-begin.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-admit.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-bound.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts packages/sdk/test/item-05/prepare-binding-compile.test.ts packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts packages/sdk/test/item-05/prepare-core.test.ts packages/sdk/test/item-05/prepare-core-bytes.test.ts packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts packages/sdk/test/item-05/run-product-function-prompt-fact.test.ts packages/sdk/test/item-05/function-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/function/core/application/resolve-output-contract-schema.ts

node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check HEAD --

if rg -n '@ts-(ignore|expect-error|nocheck)|\bany\b|\bas\s+(unknown|never)\s+as\b' packages/sdk/src/function/core/application/resolve-output-contract-schema.ts packages/sdk/src/function/core/index.ts packages/sdk/test/item-05/resolve-output-contract-schema.test.ts packages/sdk/test/item-05/function-core-boundary.test.ts; then exit 1; fi
if rg -n "(from|export[[:space:]]+.*from|import[[:space:]]*\\()[^\n]*[\"'][^\"']*(model/(core|adapters)|function/public|(\\.\\./)+public([/\"']))" packages/sdk/src/function/core/application/resolve-output-contract-schema.ts packages/sdk/src/function/core/index.ts; then exit 1; fi
if rg -n '\b(validateCompiledJsonSchemaOutputV1|parseCompiledJsonSchema|compileJsonSchemaV1)\b|(^|[,{[:space:]])(compiler|repository|snapshotReader|schemaReader)\??[[:space:]]*:' packages/sdk/src/function/core/application/resolve-output-contract-schema.ts; then exit 1; fi
if git diff --name-only HEAD -- packages/sdk/src/function/adapters/provider-wire-request-validation.ts packages/sdk/src/function/core/application/run-product-function-prepared-attempt-seize.ts packages/sdk/src/function/core/ports/run-prepared-attempt-dependencies.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts | rg .; then exit 1; fi
```

实现checkout的allowlist diff gate必须把`git diff --name-only HEAD --`与untracked files合并检查，outside exact four任何输出都失败；共享脏工作树不能冒充本WO diff。API Report verify必须为零diff。

## 8. 失败与恢复

本slice无外部副作用、持久化或rollback。get response loss不能证明是否调用成功，但get是只读且无terminal mutation；caller可重新resolve，仍不得在单次调用内自动retry。若实现发现actual `ContractAdminServiceV1.get`无法提供本页typed snapshot、需要修改public/Port/Domain/compiler、需要Model反向接口、无法保持singleton SCC或05-022 regression失败，立即把执行状态改为`blocked`并回到Contract设计，不加shim、brand旁路、second reader/compiler或Model兼容层。

## 9. 开工顺序

1. 复核05-001/004/016/022仍为`done/accepted`，本页Contract与exact four allowlist无漂移；若任一条件不成立，不开工并记录精确blocker。
2. 只实现`resolve-output-contract-schema.ts`与focused test，先证明trusted test composition的actual Admin integration、factory exact五方法shape、original receiver、exact-once get、direction-before-resolver-direct-compiler、discriminated closed error和accepted dependency throw mapping。
3. 只从Function core index增加本页六个named exports，再扩展既有Function core boundary test，证明allowed imports、Function core→Model=`0`、new source singleton SCC、05-022 unchanged和public/API零投影；不得新增全production acyclic断言。
4. 依次运行focused、完整05-022 regression、ITEM-05 full、direct strict、architecture/write-owner/API/docs/diff gates；static checks严格按revision 3的exact-four通用禁令、production-only dependency禁令与boundary AST oracle分层运行。任一失败先在本allowlist内解释根因，不能删必要fixture字面量或跨owner补丁。
5. fresh scoped A级implementation review清零Blocker/P1；协调者同步本WO为`done/accepted`后，03-029 revision 28才可按zero Function-module import的local unknown object seam消费composition注入的actual resolver。

DoD：exact four diff；focused/05-022 regression/ITEM-05 full/direct strict/static/API/docs/diff全绿；trusted composition actual-service integration、factory/input hostile gates、direction-before-resolver-direct-compiler、discriminated closed errors、accepted get coded/unknown throw、receiver/call count、new-instance parity、Function core→Model=`0`与new source singleton SCC全部有真实断言；revision 3三层static evidence全部通过，boundary必要fixture literals保留，05-022 exact四文件diff=`0`；不声称current full production SCC已清零。fresh scoped A级implementation review Blocker/P1=`0/0`后，协调者把本WO同步为`done/accepted`并把zero-import object-injection seam交03-029 revision 28。

## 10. 验收结果

2026-08-28 revision 3 已 `ready/done/accepted`。exact four实现与测试通过fresh scoped A级implementation review=`ACCEPT 0/0/0`；focused=`19/19`、05-022 regression=`209/209`、ITEM-05 full=`1842/1842`，direct strict、architecture、write-owner、API baseline、docs、diff与三层static gate均通过。05-022冻结四文件diff=0，Function core→Model=0，新source为scoped singleton且没有public/API投影。当前03-029 rev27全局SCC仍保留，必须由revision 28消费本checkpoint后关闭。
