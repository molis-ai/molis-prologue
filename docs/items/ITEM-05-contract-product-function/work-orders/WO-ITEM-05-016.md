# WO-ITEM-05-016 Function Contract / ProductFunction catalog core consolidation

> 把Function最上游的Contract、ProductFunction catalog、schema validation与attachment lifecycle整理为第一个真实module-local core；把Admin/attachment registry实现留在adapter，并删除两个只做转发的Application wrapper。除明确记录的内部Port瘦身、类型owner归位与非法ExactRef fail-closed修复外，不改变产品行为、public API、wire/schema、状态机、安全或能力成熟度。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-016` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 执行阻塞 | 无；revision 2 fresh scoped A级设计复核 `Blocker/P1=0/0`；revision 3仅把public Contract投影路径纠正为architecture gate允许的core index |
| 验收状态 | `accepted`；fresh scoped A级实现终审 `Blocker/P1/P2=0/0/1`，唯一P2误导断言已删除并定向复验 |
| 直接前置 | Model closure `WO-ITEM-03-035 done/accepted`（`ad9d613a`）；ITEM-05既有001～006及其已验收修正 |
| 后继 | Function prepare core consolidation；再串行整理prompt/run与prepared-attempt；不解冻007～015父页或M2 |
| 迁移分类 | `机械归位 + 内部Port dependency inversion + adapter拆分 + 重复wrapper删除`；vendor copy=`0` |
| 风险等级 | `A`：内部repository/attachment Port、Admin adapter、ExactRef、public facade import与durable CRUD回归 |
| 完成等级 | `功能可用 / internal_implemented`；现有public compile/validation surface保持，ProductFunction Runtime composition仍不新增 |

## 1. 功能与目标

Function当前有32个flat Domain、134个flat Application、5个flat Ports，共171个生产文件、约44944行与575条模块内静态依赖；没有`function/core`。现图存在两个两节点SCC：`ports/contract-repository.ts ↔ application/contract-admin.ts`与`ports/function-repository.ts ↔ application/function-admin.ts`。同时两个registry Port文件混有ITEM-06 Admin factory/translator实现，两个Application文件仅重导出Domain函数，边界和真实owner不清楚。

本刀只整理最上游17文件内聚簇：16条flat source迁移、合并或拆分，既有`adapters/contract-admin-repository.ts`原位保留并换向；建立Function第一份真实`core/{domain,application,ports,index.ts}`。基线外部production incoming为21条/11个同模块文件；13个direct-import测试加1个public governance baseline合计14 files / 159 tests；ITEM-05 full为167 files / 903 tests，加Function public governance为168 / 910。现有API baseline digest为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。

非目标：不搬prepare、prompt/run或prepared-attempt其余文件；不实现007～015父页、typed command、public ProductFunction facade、Result validation、retry/fallback、Harness或Agent integration；不新增composition/Runtime registration；不改fixture、package export、Host/Storage/Admin generic实现、Model/Session/Operation/Tool；不创建兼容shim、空extension/testing目录或第二registry/repository。

## 2. 必要背景与系统边界

001～006已经冻结Contract compile/validation、Contract/ProductFunction Admin、PromptBuilder与Validator attachment行为。本刀把这些accepted owner按当前architecture归位，不重设计其产品语义。Function core只依赖Kernel稳定类型、canonical JSON、SHA与checked ExactRef seam；Atomic Store、Clock、generic Admin mutation/query/delete、ExecutableAttachmentRegistry与Admin error翻译均属于adapter。

`ProductFunctionRepositoryPortV1`当前继承的`ContractReferenceTruthPortV1`只服务Contract Admin adapter的tombstone guard，不被ProductFunction Application调用；`StablePage`也只因Host存储shape泄入semantic repository Port。revision 1显式把两者从core Port剥离：core定义同shape的`FunctionRepositoryPageV1<T>`，ProductFunction repository只保留Application真实使用的CRUD；Contract adapter直接接收adapter层`AdminReferenceTruthAdapter<"contract", ContractStoredDefinitionV1>`。这是内部依赖反转，不改变任何public API、repository CRUD方法、结果字段或运行行为。

## 3. 架构位置与调用链

精确迁移如下：

```text
function/domain/{contract-direction,contract,product-function,prompt-builder,schema-validation}.ts
→ function/core/domain/<same>.ts

function/domain/compiled-schema-validation.ts
→ function/core/application/compiled-schema-validation.ts  # 唯一真实实现
function/application/compiled-schema-validation.ts          # 删除重复re-export wrapper
function/application/contract-compile.ts                     # 删除重复re-export wrapper；public经core index投影Domain symbol

function/application/{contract-admin,function-admin,prompt-builder-attachments,validator-attachments}.ts
→ function/core/application/<same>.ts

function/ports/{contract-repository,function-repository}.ts
→ function/core/ports/<same>.ts
function/ports/prompt-builder-registry.ts
→ function/core/ports/prompt-builder-registry.ts             # declarations only
  + function/adapters/prompt-builder-admin-registry.ts        # existing factory/translator
function/ports/validator-registry.ts
→ function/core/ports/validator-registry.ts                   # declarations only
  + function/adapters/validator-admin-registry.ts             # existing factory/translator

function/adapters/contract-admin-repository.ts                # 原位换向
function/core/index.ts                                        # 新建exact named projectors
```

`ContractSnapshot<T>`连同非export `contractType` symbol原样归`core/domain/contract.ts`，`ProductFunctionSnapshot`原样归`core/domain/product-function.ts`且state仍只允许`active`；`DefinitionMutationReceipt`仍由`core/application/contract-admin.ts`拥有。两个Application从Domain消费snapshot并经core index保持同名投影。`FunctionRepositoryPageV1<T>`唯一声明在`core/ports/contract-repository.ts`，function repository复用；Application继续从Port `list` ReturnType派生page，不建立第二page owner。两个repository Port不再import Application、Host或Kernel Admin，两个SCC拆成singleton。registry core Port只拥有callable/descriptor/result/Port declarations，不import`kernel/admin/*`；两个adapter唯一拥有generic attachment registry翻译、Admin error认证与factory。

九个`prepare-binding-{bundle-refs,claimed-digests,fingerprints,freeze-entries,function-contract-refs,model-resolution,output-validator,prompt-builder,schema-kind}.ts`改为消费core Domain；两个`function/public/{compiled-schema-validation,contract}.ts`都只从`function/core/index.ts`做exact named薄投影。现行architecture gate把core index作为允许的Application-facing module boundary，禁止public直连core Domain；revision 3据此纠正原draft物理边，不改变export名、API或行为，也不新增wrapper。排除target内部边和core index projector后，Function之外direct-import core implementation的production importer保持0。经public facade间接消费的七个foreign production consumer为`app-data/application/{app-data-batch-service,app-data-compatibility-service,app-data-migration-service,app-data-repair-service,app-data-service,collection-registry-service,secure-record-commit-service}.ts`；它们不改路径但必须跑行为闭包。

## 4. 技术逻辑

先建立core Domain并把compiled-schema validation真实逻辑归Application，随后迁移repository declarations与两个Admin service，打断Application↔Port SCC。再把两个registry文件按declaration/implementation拆分，迁移attachment lifecycle，最后换向既有adapter、九个prepare Domain consumer、两个public facade和十三个测试consumer；全部换向后原子删除16条flat source。

本刀触及的八个ExactRef生产owner全部收敛：五个core site为`product-function.ts`、`contract-admin.ts`、`function-admin.ts`、`prompt-builder-attachments.ts`、`validator-attachments.ts`；三个adapter site为`contract-admin-repository.ts`、`prompt-builder-admin-registry.ts`、`validator-admin-registry.ts`。它们删除`kernel/admin/exact-ref`依赖和本地`REF_KEYS` grammar，统一调用`kernel/core/index.ts#decodeExactRefV1`并先判`status`；`product-function.ts`需要canonical bytes时调用同入口`encodeCanonicalExactRefV1`并先判`status`。

ExactRef边界按site冻结如下；“原始frozen”指先对dependency/producer返回的原对象做`Object.isFrozen`真实性检查，再使用decoder的fresh frozen projection，不能用decoder返回副本冒充原对象已冻结：

| site | 输入与原始frozen要求 | invalid映射与零调用 | 合法输出不变量 |
|---|---|---|---|
| `product-function.ts` | caller definition ref不要求原始frozen | 保持对应`FUNCTION_*_REF_INVALID` issue；SHA=`0` | decoder fresh frozen ref；checked encoder保持既有ExactRef digest preimage bytes |
| `contract-admin.ts` | caller CRUD ref不要求原始frozen；repository snapshot/receipt/error context ref继续要求原始frozen | caller invalid=`CONTRACT_INVALID`且repository=`0`；producer invalid沿既有`CONTRACT_ADMIN_UNAVAILABLE`/`RECONCILIATION_REQUIRED`分支 | caller ref fresh frozen；可信producer ref仍须原始frozen后再safe-project |
| `function-admin.ts` | caller CRUD/filter ref不要求原始frozen；repository snapshot/write/delete/page与Admin error的outer container继续要求原始frozen，但其nested snapshot/receipt/previous/tombstone/Admin-error ref当前不要求原始frozen；只有contract-guard error的nested `contractRef`继续要求原始frozen | caller invalid=`FUNCTION_INVALID`且repository=`0`；producer invalid沿既有`CONTRACT_MISMATCH`/`RECONCILIATION_REQUIRED`分支 | 所有accepted nested ref由decoder投影为fresh frozen；不得给当前未检查的producer nested ref新增original-frozen门，guard路径既有门保持 |
| `prompt-builder-attachments.ts` | caller `functionRef`不要求原始frozen；registry accepted descriptor/receipt/lease继续要求原始frozen | invalid=`FUNCTION_INVALID`或既有`contract_mismatch`，registry/callback=`0` | accepted ref fresh frozen；descriptor/binding/receipt/lease digest与receiver不变 |
| `validator-attachments.ts` | caller `contractRef`不要求原始frozen；registry accepted descriptor/receipt/lease继续要求原始frozen | invalid=`CONTRACT_INVALID`或既有`contract_mismatch`，registry/validator=`0` | accepted ref fresh frozen；descriptor/binding/receipt/lease digest不变 |
| `contract-admin-repository.ts` | adapter CRUD/get ref不要求原始frozen；generic Admin snapshot/receipt/tombstone ref继续要求原始frozen | input invalid=`ADMIN_INPUT_INVALID`且Store/Admin service=`0`；producer invalid=`CONTRACT_MISMATCH` | fresh frozen input projection；producer原始frozen、owner/CAS/codec/digest不变 |
| `prompt-builder-admin-registry.ts` | generic registry descriptor中的ref继续要求原始frozen | malformed/unfrozen=`contract_mismatch`且callback=`0` | descriptor comparison、receipt/lease projection与runtime id不变 |
| `validator-admin-registry.ts` | generic registry descriptor中的ref继续要求原始frozen | malformed/unfrozen=`contract_mismatch`且validator=`0` | descriptor comparison、receipt/lease projection与runtime id不变 |

Kernel decoder比旧`contract-admin.ts`和`contract-admin-repository.ts`的局部parser更严格：空串、UTF-8超长、非法字符与unpaired surrogate id从未属于Kernel ExactRef Contract，但旧代码会误收。本revision明确授权把这些输入收紧为上表既有错误；这不是静默重分包变化。合法ExactRef的错误映射、safe projection、fresh-frozen与identity/digest bytes不变；original-frozen producer guard只在上表明确存在的字段保持，既不放宽也不扩张到当前未检查的nested ref。

`function/core/index.ts`只使用显式named exports，不`export *`。其可机械验证规则是：投影本刀14个core source（5 Domain、1 compiled-schema Application、4 Application、2 repository Port、2 registry declaration Port）的全部exported declarations；`ContractSnapshot`与`ProductFunctionSnapshot`由迁移后的Domain投影，新增`FunctionRepositoryPageV1`由repository Port投影；明确排除private `contractType`、adapter-only `ContractReferenceTruthPortV1`、`createPromptBuilderRegistryPortV1`、`createValidatorRegistryPortV1`以及任何adapter symbol。topology test必须把该规则解析成expected symbol set并与index逐符号相等。core内部direct relative import，不经index自引。

## 5. Contract

### CTR-ITEM-05-173

- **Surface：** Function core Domain/Application/Port declarations与accepted functions按§4机械规则经`function/core/index.ts`exact named投影；现有`function/public/{contract,compiled-schema-validation}.ts`只从该core index做exact named薄投影，导出名与API Report逐字不变；private brand、adapter-only reference truth与adapter factory不进入core/public/package。
- **输入 / 输出：** Contract/ProductFunction compile、schema validation、Admin CRUD/list、PromptBuilder/Validator attach-resolve-detach的closed输入、输出、call count与字段逐字保持。`FunctionRepositoryPageV1<T>`结构固定为`{items:readonly T[],nextCursor?:string,snapshotDigest:string}`，替代core对Host `StablePage`的type依赖但不改变runtime shape。`ContractSnapshot<T>`/`ProductFunctionSnapshot`运行shape与symbol brand不变。
- **内部Port revision：** `ContractRepositoryPortV1`与`ProductFunctionRepositoryPortV1`保留现有CRUD签名；后者不再继承adapter-only reference-truth方法，`createProductFunctionAdminServiceV1`的repository required callable set从`create/update/delete/get/list/inspect/commitTombstone`七项收窄为CRUD五项。这是本刀唯一允许改变的internal factory acceptance：CRUD-only repository可以构造，缺任一CRUD仍在I/O前拒绝，带legacy `inspect/commitTombstone` extra不影响；proper repository的CRUD/receipt行为逐字不变。Contract tombstone guard改由`contract-admin-repository.ts`直接注入`AdminReferenceTruthAdapter<"contract",ContractStoredDefinitionV1>`，控制顺序和结果不变。registry Port只保留declaration；`createPromptBuilderRegistryPortV1`与`createValidatorRegistryPortV1`名称/输入/输出不变但物理owner转入adapter。
- **稳定错误：** 既有Contract、Function Admin、PromptBuilder、Validator、Admin映射、retry/recovery、安全context逐字不变。显式Contract修复：§4八site按同一Kernel decoder校验；历史局部parser错误接受的空串、UTF-8超长、非法字符或unpaired-surrogate id显式按§4原调用点错误fail closed且下游调用为0；accessor、extra-key继续拒绝。可信producer的original-frozen门逐字段遵循§4：已有门不放宽，当前未检查的nested ref不新增门。合法ExactRef的ref输出、digest bytes与call order不变，不泄raw Admin错误或cause。
- **Mock / 消费方：** 21条/11文件同模块direct production consumer、13份direct-import baseline测试与1份public governance baseline同刀换向或复核；两个public facade的7个ITEM-27 foreign production consumers不改路径，但必须跑其99-test行为闭包。Function之外direct-import core implementation的production consumer保持0。现有public compile/validation consumer继续通过同一package surface；blocked parent WO仍blocked。
- **版本：** topology revision=`1`；fixture/wire/schema/digest/public/API/capability maturity不变。内部Port物理owner与adapter-only inheritance移除属于本revision；恢复旧SCC、Host/Admin core依赖或双factory为breaking。

## 6. 行为与边界

- Contract canonical JSON、schema keyword/limit/counting、compiled provenance、fingerprint与issue ordering逐字不变；两个删除的wrapper不得留下shim。
- Contract/ProductFunction Admin的create/update/delete/get/list、no-op、idempotency、CAS、reference guard、response loss/restart、concurrency、safe error projection与redaction不变。adapter仍是唯一Store codec/mutation/query/delete owner。
- PromptBuilder/Validator attach、resolveUseLease、detach的descriptor/binding/receipt/lease digest、runtime instance、receiver、method capture、mutation isolation、missing/mismatch/duplicate与forged Admin error映射不变。callback/lease不持久化。
- Domain/Application/Port core禁止import`function/adapters|public|testing|composition`、`host/*`或`kernel/admin/*`；adapter可依赖core与generic Admin。跨模块Application deep import保持0。
- 八个本刀触及的ExactRef core/adapter site只消费Kernel core checked result；malformed/surrogate/accessor/extra-key在信任边界fail closed，invalid前SHA/registry/repository/Store/callback/validator为0；可信producer的原始unfrozen ref只在§4现有字段门拒绝，不向Function Admin其余nested ref扩张，成功ref保持各site既有identity/fresh-frozen约束，Admin/本地grammar与unchecked value为0。
- public facade只从core index做薄投影，不直连core Domain，也不吸收compile、validation、Admin或registry实现；package export/API digest不变。
- 本刀不创建Function production composition。现有public compile/validation已可用，ProductFunction prepare/run仍按原状态；不得把`internal_implemented`冒充`composed/public/consumer_proven`。

Production allowlist为本WO §3全部17个现有/目标文件、`function/core/index.ts`、九个prepare-binding consumer与两个public facade。Test allowlist为：

```text
packages/sdk/test/item-05/{contract-schema,schema-validation,compiled-schema-validation,
  compiled-schema,semantic-validator-descriptor,contract-direction,contract-admin,function-admin,
  prompt-builder,validator-attachment,function-core-boundary}.test.ts
packages/sdk/test/item-03/{provider-contract,anthropic-adapter}.test.ts
packages/sdk/test/item-14/p0/tool-broker-prepare.test.ts
packages/sdk/test/governance/function-p0-surface.test.ts
```

Docs allowlist为ITEM-05 README/plan/contract/behavior/本WO及主Session串行更新的GOAL/roadmap。禁止修改fixture、007～015父页内容/状态、其它Function prepare/run实现、Kernel/Admin/Host/Storage、package/API baseline、requirements或architecture。

不修改但必须运行的foreign public consumer回归为ITEM-27 `{app-data-record,app-data-record-migration,app-data-compatibility,app-data-repair,collection-registry,secure-record-commit,app-data-batch}.test.ts`，基线7 files / 99 tests。

## 7. 验收

实现后运行14份baseline test加新增`function-core-boundary.test.ts`、ITEM-05 full、strict与静态门：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-05/{contract-schema,schema-validation,compiled-schema-validation,compiled-schema,semantic-validator-descriptor,contract-direction,contract-admin,function-admin,prompt-builder,validator-attachment,function-core-boundary}.test.ts \
  packages/sdk/test/item-03/{provider-contract,anthropic-adapter}.test.ts \
  packages/sdk/test/item-14/p0/tool-broker-prepare.test.ts \
  packages/sdk/test/governance/function-p0-surface.test.ts \
  --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 packages/sdk/test/governance/function-p0-surface.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/{app-data-record,app-data-record-migration,app-data-compatibility,app-data-repair,collection-registry,secure-record-commit,app-data-batch}.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false \
  --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext \
  --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames \
  --resolveJsonModule --skipLibCheck false --types node,vitest \
  packages/sdk/src/function/core/domain/*.ts \
  packages/sdk/src/function/core/application/*.ts \
  packages/sdk/src/function/core/ports/*.ts \
  packages/sdk/src/function/core/index.ts \
  packages/sdk/src/function/adapters/{contract-admin-repository,prompt-builder-admin-registry,validator-admin-registry}.ts \
  packages/sdk/src/function/public/{contract,compiled-schema-validation}.ts
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-write-owners.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh repository-external root>' --build-id item-05-016-function-catalog-core
node scripts/test-clean-consumer.mjs --candidate-root '<same root>' --candidate-build-id item-05-016-function-catalog-core --candidate-locator-ref '<builder locator>'
```

Topology test必须用TypeScript AST+module resolution证明：16条flat source/specifier/shim为0；16个迁移/拆分target和原位adapter存在且singleton SCC；21条/11个direct production consumer与13个direct-import baseline test consumer全部换向，1个public governance baseline保持package-surface检查；两个public facade只import core index且无public→core/domain物理边；core reverse、Host/Admin edge、跨模块Application deep import为0；两个repository SCC、Application snapshot owner、duplicate registry factory/translator、wrapper与page owner为0；core index与§4 expected symbol set逐符号相等且不导出adapter；Function之外direct-import core implementation的production importer保持0。

Mutant至少覆盖：旧static/export/import-equals/dynamic/require specifier；漏target/consumer/projector或多投影private/adapter symbol；core→adapter/public/testing/Host/Admin；Port→Application；恢复ProductFunction Port reference-truth inheritance或七方法factory guard；漏任一CRUD guard；registry implementation回流Port或第二factory；public吸收实现；wrapper/shim复活；八个site任一Admin/本地/unchecked ExactRef复入；接受malformed/surrogate/accessor/extra-key、用decoder副本绕过§4既有producer original-frozen guard、或向Function Admin当前未检查的nested ref新增frozen门；invalid触发SHA/registry/repository/Store/callback/validator；Admin CRUD、CAS/restart或attachment digest/call count漂移。

Definition of Done：baseline`14/159`、ITEM-05 full`167/903`、Function public governance合计`168/910`与ITEM-27 foreign consumer`7/99`不回退，新增topology mutant全绿；strict、write-owner、architecture、API、docs/diff、RC与clean-installed consumer通过；flat source、两个SCC、core Host/Admin/reverse边、重复wrapper/factory/page/snapshot/ExactRef owner与漏迁consumer清零；fresh A级实现review Blocker/P1=`0/0`。

验收结果（2026-08-26）：focused含新增topology与八站点ExactRef黑盒证据为`15 files / 174 tests`；ITEM-05 full加Function governance为`169 / 925`；ITEM-27 foreign public consumer为`7 / 99`。scoped strict、全仓typecheck、write-owner、architecture、API baseline、docs/diff均通过，API digest保持`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。RC build=`verified`、tarball digest=`sha256:a82fbfc87586be524bbd1832ab057321d824eb9d04135fdf919fa9076051dbcd`，clean-installed 21-specifier consumer=`passed`且`@prologue/sdk/function` resolution/typecheck/execution通过。fresh A级终审先报两个P1，修正public facade与ExactRef行为证据后`ACCEPT`、Blocker/P1/P2=`0/0/1`；唯一P2是对不存在字段的误导断言，已删除并以`function-admin + topology 31/31`复验。

## 8. 失败与恢复

若实现需要改变public/API、repository CRUD方法或runtime result shape、schema/wire/digest/fixture、Admin状态机/CAS/reference guard/recovery、attachment lifecycle、Kernel/Admin/Host owner、blocked parent状态或capability availability，立即停止并回设计。迁移中断必须把16条source、17文件内聚簇及全部consumer恢复到同一旧基线，不能留下新旧双路径、partial core index或compat shim。

本刀不执行真实用户写入；rollback是代码级原子恢复。durable行为沿用既有Admin adapter与Store，无migration、双读、第二ledger或补偿写。

## 9. 开工顺序

1. 冻结17文件内聚簇、21/11 direct production consumer、14/159 focused、167/903 ITEM-05、168/910 governance合计与7/99 foreign public consumer基线；2. 归位Domain和snapshot owner，合并compiled validation并删除两个wrapper；3. 建立semantic repository Ports、收窄唯一factory guard并迁移Admin Application，拆掉两个SCC；4. 拆registry declaration/adapter implementation并迁移attachment lifecycle；5. 收敛八个ExactRef site并原子换向adapter、prepare/public/test consumer，删除flat source；6. 加topology/mutant门并跑focused→full→foreign consumer→strict/static→RC/clean；7. fresh A级实现终审；8. 主Session同步accepted并在本地main checkpoint；9. JIT设计下一Function prepare core切片，M2继续冻结。
