# WO-ITEM-03-035 Usage receipt / Budget topology consolidation

> 把 durable Usage 领域、repository Port 与提交用例收入 Model core，把 Atomic Store codec/CAS binding 归 adapter，并把尚未装配的 Budget fragments 明确归 extension。除内部 Application factory 改为 repository injection 与 ExactRef owner 收敛外，不改变既有行为、public/Port Contract、schema、状态机或成熟度。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-035` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 执行阻塞 | 无；revision 2 fresh scoped A级设计复核与实现终审Blocker/P1/P2均为`0/0/0` |
| 验收状态 | `accepted` |
| 直接前置 | 语义前置 `WO-ITEM-03-031 done/accepted`；调度前置 `WO-ITEM-03-034 done/accepted`（`7e60871a`） |
| 后继 | Model closure gate；其通过后只恢复 `WO-ITEM-03-029` JIT设计复核，不自动解冻实现 |
| 迁移分类 | `机械归位 + repository dependency inversion + Kernel ExactRef适配复用`；vendor copy=`0` |
| 风险等级 | `A`：durable schema/codec、identity、CAS/Clock、response loss、Operation terminal binding |
| 完成等级 | `功能可用 / internal_implemented`；Usage与Budget仍无production composition/public Runtime attachment |

## 1. 功能与目标

当前 Model 最后九个 flat production source为：`domain/usage.ts`、`ports/usage-repository.ts`、`application/{commit-usage,usage-receipt-store}.ts`与五个`domain/usage-budget-*.ts`。`provider-usage-terminal.ts`已位于adapter，但仍消费旧路径。十个目标production文件的TypeScript AST基线为16条内部import edge、全部singleton SCC；排除目标集合后的production incoming consumer为0，十二个static-import consumer全部是测试。Focused基线为十一份Vitest文件`173/173`，project typecheck、architecture与API baseline均通过。

现有层级错误有两处：`usage-repository.ts`把semantic repository Port与Atomic Store kind/codec/bind input混在一起；`commit-usage.ts`直接创建Store adapter，使core Application依赖具体持久化实现。本刀必须把Usage Domain、repository Port与commit use case收入core；把Store/codec/CAS收入adapter；把五个尚未装配的Budget纯片段收入extension。`provider-usage-terminal.ts`只换向并收敛ExactRef owner，不新增生产接线。

非目标：不实现或解冻029；不新增Budget ledger/service/reserve/settle、Usage query、public/package export、Runtime registration、composition或Host attachment；不改Operation、Host、Storage、Provider协议、fixture literal、API Report baseline、schema migration或能力可用性；不合并CTR-ITEM-03-057明确冻结的Budget decimal grammar。

## 2. 必要背景与系统边界

031已经冻结schema 2 Usage、唯一Clock/receipt/key owner与Operation terminal binding，034已经关闭Model前一批flat路径；因此035只处理最后九个flat source及terminal adapter换向。Operation、Host、Storage、public/package、Runtime/composition、029与Budget产品能力均是不可跨越的系统边界。

## 3. 架构位置与调用链

九个旧flat source原子迁移：

```text
model/domain/usage.ts
→ model/core/domain/usage.ts

model/ports/usage-repository.ts
→ model/core/ports/usage-repository.ts

model/application/commit-usage.ts
→ model/core/application/commit-usage.ts

model/application/usage-receipt-store.ts
→ model/adapters/usage-receipt-store.ts

model/domain/usage-budget-{codec,limits,config,accounting,visibility}.ts
→ model/extensions/usage-budget/domain/usage-budget-{codec,limits,config,accounting,visibility}.ts
```

原位修改`model/adapters/provider-usage-terminal.ts`与`model/core/index.ts`。不创建extension barrel、空目录、compat shim或单层转发文件。

目标依赖固定为：

```text
Usage core Domain → Kernel core ExactRef + Kernel identity/SHA
Usage core Port → Usage core Domain + Kernel ExactRef type
Usage core Application → Usage core Domain + Usage repository Port
Store adapter → Kernel Store/identity/SHA + Usage core
Terminal adapter → Kernel Clock/core ExactRef + Model core
Budget extension → Usage core + Kernel core ExactRef；extension内部保持codec→limits→config/accounting DAG
```

core禁止依赖adapter/extension/public/testing/composition/Admin/Host/Storage；Budget extension禁止依赖adapter、public、composition或Runtime。跨模块Application deep import保持0。十个target迁移后仍全部singleton SCC。

`model/core/index.ts`对Usage三个core target各建立且仅建立一条named projector，完整投影其exported declarations；不得`export *`，不得投影Store adapter、terminal adapter或Budget extension。core内部使用direct relative import，不经`core/index.ts`自引。

## 4. 技术逻辑

执行先建立Usage core Domain/Port/Application并把commit binder改为repository injection，再迁移Store adapter和terminal adapter imports，最后迁移五个Budget extension并一次性换向十二个测试consumer。九个旧source只在全部target与consumer可编译后删除；不得用shim、临时barrel或scanner exemption维持中间态。

## 5. Contract

### CTR-ITEM-03-090

- **Surface：** 三个Usage core target经`model/core/index.ts`完整named投影；Store/terminal adapter与Budget extension只保留direct internal source，不进入public/package/Runtime/composition。
- **输入 / 输出：** repository Port的persist/get/inspect DTO与结果逐字保持CTR-087；commit binder唯一改为closed`{schemaVersion:1,repository}`→frozen`{commit,get,inspect}`，Store binder仍为`{schemaVersion:1,store,owner}`→frozen`{persist,get,inspect}`。
- **稳定错误：** 五个Usage错误码、retry/recovery、安全shape、CAS/response-loss映射及Budget live/stored错误边界不变；ExactRef invalid按调用域映射`MODEL_INPUT_INVALID`或`STORAGE_CORRUPT`。
- **Mock / 消费方：** 十二个static consumer全部是测试；real Atomic Store/Usage Application/Host Clock与Operation组合回归继续使用production source。外部production incoming保持0，029仍是未来唯一production接线owner。
- **版本：** topology revision=`2`；receipt/stored codec schema 2、command/factory schema 1、wire/digest/fixture/public/API与capability maturity不变。

本WO只修订CTR-ITEM-03-087的内部composition seam：

- `model/core/ports/usage-repository.ts`唯一拥有`UsageReceiptPersistInputV2`、`UsageReceiptReadInputV2`、`UsageReceiptInspectResultV2`与`UsageReceiptRepositoryV2`；Port不再导入`AtomicStorePort`或`OwnerScope`，也不声明Store kind/codec/bind input。
- `model/core/application/commit-usage.ts`唯一拥有`BindUsageReceiptCommitInputV2={schemaVersion:1,repository:UsageReceiptRepositoryV2}`、`UsageReceiptCommitApplicationV2`与`bindUsageReceiptCommitV2(input:unknown)`。factory根exact仅`schemaVersion,repository`；repository nested exact仅own enumerable data methods`persist,get,inspect`。构造时三方法各捕获一次并保留original receiver；后续不重读、不`bind`、不decorate、不fallback。返回exact frozen`{commit,get,inspect}`。三command closed shape及输出继续逐字等于CTR-087；Application只做command validation与repository delegation。
- `model/adapters/usage-receipt-store.ts`唯一拥有`USAGE_RECEIPT_STORE_KIND`、`USAGE_RECEIPT_CODEC_ID`、`USAGE_RECEIPT_CODEC_VERSION`、`BindUsageReceiptStoreInputV2`、stored record、`USAGE_RECEIPT_STORE_CODEC_V2`与`bindUsageReceiptStoreV2`。其factory仍接exact`{schemaVersion:1,store,owner}`，Store允许accepted Atomic Store extras但只捕获own-data`get/commit`，owner仍exact`{appId,ownerSubjectId}`。
- `provider-usage-terminal.ts`继续只消费完整同一个`UsageReceiptCommitApplicationV2`和Host Clock。当前production incoming caller仍为0；future 029是唯一production接线owner。本刀不得新增attachment或把test composition表述为production composition。
- `@prologue/sdk`、public subpath、API Report、Runtime registry、Host attachment和capability availability不变；Usage/Budget成熟度保持`internal_implemented`。

除上述内部Application bind input从`{store,owner}`改为`{repository}`外，CTR-ITEM-03-087的Domain、repository方法、terminal source、错误、wire/schema与Operation seam逐字不变。此修订不改变public Contract或repository Port方法。

## 6. 行为与边界

以下行为必须逐项保持：

- receipt/stored codec schema=`2`，command/factory schema=`1`；Store kind=`model.usage-receipt`、codec id=`prologue.model.usage-receipt`、codec version=`2`。
- Usage ref继续由exact Operation+Attempt与tag`prologue-model-usage-identity-v1\0`生成，revision恒1。terminal-source/receipt/observation/pricing digest tag、FRAME顺序、pricing absent的五个empty frame、half-up cost公式与全部literal逐字不变。
- reported/estimated/unknown闭集不变；unknown token/cost永不替换为0。
- Store顺序保持validate→exact get→`expectedRevision=0` commit；existing same digest replay、different digest conflict。Atomic commit throw后post-read=0、retry=0并投影`USAGE_UNAVAILABLE`。
- terminal source继续是唯一response-loss post-inspect owner，最多一次；winner/conflict/corrupt/reconciliation分类不变。Clock只在initial inspect absent后采样一次；same replay不读Clock、不commit。并发absent caller可各采Clock/commit，但CAS只有一个winner，loser只读取同facts winner。
- dependency必须是own enumerable data method；accessor、inherited、extra、Proxy或malformed依赖在调用前按原调用域失败。所有factory method只捕获一次，使用`.call(originalReceiver, input)`，构造后method mutation不生效。
- 五个Usage错误码及retry/recovery、安全error shape不变；不泄露正文、Tool args、reasoning、header、secret、owner、绝对路径或raw cause。
- Operation组合回归保持`applied→replayed→new-key no_change`，并证明terminal source与Operation窄view最终消费同一个真实Usage Application/Store authority和同一个Host Clock authority。
- Budget五文件仍只有pure codec/limits/config/accounting/terminal-visible-ref intersection；无ledger/service/reservation、production importer、core/public/runtime/composition export，稳定unavailable。

### ExactRef owner

实际需要收敛的是四个production import site：`usage.ts`、`provider-usage-terminal.ts`、`usage-budget-config.ts`、`usage-budget-visibility.ts`。四者删除`kernel/admin/exact-ref`，改用`kernel/core/index.ts#decodeExactRefV1`并先判`status`；`usage.ts`的canonical digest bytes另外使用同一入口的`encodeCanonicalExactRefV1`并先判`status`。不得保留本地`kind/id/revision` grammar、unchecked `.value`或第二wrapper。

错误映射必须保持调用域：live Usage、terminal source和Budget visibility invalid继续为`MODEL_INPUT_INVALID`；Budget config live encode invalid为`MODEL_INPUT_INVALID`，stored decode invalid为`STORAGE_CORRUPT`。decoder invalid时Clock、Store、SHA/digest与repository call均为0。所有成功ref继续fresh frozen；terminal/budget输出的ref identity只按既有测试保持，不把caller object意外直传。

### 修改范围

Production/source allowlist：

```text
packages/sdk/src/model/domain/usage.ts                                      # 删除
packages/sdk/src/model/ports/usage-repository.ts                            # 删除
packages/sdk/src/model/application/commit-usage.ts                          # 删除
packages/sdk/src/model/application/usage-receipt-store.ts                   # 删除
packages/sdk/src/model/domain/usage-budget-{codec,limits,config,accounting,visibility}.ts # 删除
packages/sdk/src/model/core/domain/usage.ts
packages/sdk/src/model/core/ports/usage-repository.ts
packages/sdk/src/model/core/application/commit-usage.ts
packages/sdk/src/model/adapters/usage-receipt-store.ts
packages/sdk/src/model/adapters/provider-usage-terminal.ts
packages/sdk/src/model/extensions/usage-budget/domain/usage-budget-{codec,limits,config,accounting,visibility}.ts
packages/sdk/src/model/core/index.ts
```

Test allowlist共十三份：十一份Vitest direct tests、`model-call-core.typecheck.ts`与`model-core-boundary.test.ts`。

```text
packages/sdk/test/item-03/{usage-domain,usage-cost-stored-record,usage-receipt-identity,
  usage-receipt-store,usage-receipt-commit,provider-usage-terminal,
  usage-budget-codec,usage-budget-limits,usage-budget-config,
  usage-budget-accounting,usage-budget-visibility}.test.ts
packages/sdk/test/item-03/model-call-core.typecheck.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
```

Operation回归`packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts`只运行、不修改。Docs allowlist为ITEM-03 `README.md/plan.md/contract.md/behavior.md`与本WO；GOAL/roadmap只由主Session在设计ready与accepted时串行同步。

禁止修改fixture、029、Operation/Host/Storage/Public/Runtime/composition、package exports/API baseline、requirements/architecture或其它Item source/test。

## 7. 验收

实现后运行：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03/{usage-domain,usage-cost-stored-record,usage-receipt-identity,usage-receipt-store,usage-receipt-commit,provider-usage-terminal,usage-budget-codec,usage-budget-limits,usage-budget-config,usage-budget-accounting,usage-budget-visibility}.test.ts \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts \
  --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache --typecheck.only packages/sdk/test/item-03/model-call-core.typecheck.ts

node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false \
  --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext \
  --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames \
  --resolveJsonModule --skipLibCheck false --types node,vitest \
  packages/sdk/src/model/core/domain/usage.ts \
  packages/sdk/src/model/core/ports/usage-repository.ts \
  packages/sdk/src/model/core/application/commit-usage.ts \
  packages/sdk/src/model/adapters/usage-receipt-store.ts \
  packages/sdk/src/model/adapters/provider-usage-terminal.ts \
  packages/sdk/src/model/extensions/usage-budget/domain/*.ts \
  packages/sdk/src/model/core/index.ts
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-write-owners.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh canonical repository-external root>' --build-id item-03-035-usage-topology
node scripts/test-clean-consumer.mjs --candidate-root '<same external root>' --candidate-build-id item-03-035-usage-topology --candidate-locator-ref '<builder stdout rcCandidateLocatorRef literal>'
```

`model-core-boundary.test.ts`必须以TypeScript AST+module resolution证明：九个旧file/specifier/shim为0；十个target全部存在且为singleton SCC；十二个static-import consumer全部换向；排除target内部边与core index三条exact named projector后，external production incoming仍为0；core Application不含Store/owner/AtomicStore/adapter import；Store constants/codec/bind factory只有adapter owner；core index完整投影三个core target且不导出adapter/Budget；core reverse、extension→adapter/public/composition、跨模块Application deep import、重复owner为0；Budget无production importer/registration；四个ExactRef site均消费checked Kernel core result且无Admin/local grammar。

Mutant至少覆盖：任一旧static/export/import-equals/dynamic/require specifier；漏一个target或consumer；core经index自引或反向import adapter/Admin/Host/Storage；Application重新bind Store；Store常量回流Port；core index漏/多projector或导出adapter/Budget；Budget出现production importer；四处任一Admin/local/unchecked ExactRef复入；repository method receiver丢失、构造后重读或accessor/extra被接受；schema/tag/FRAME/literal、Clock/Store调用数、CAS response-loss或Operation disposition漂移。

Definition of Done：focused与ITEM-03 full、typecheck、write-owner、architecture、API、docs/diff、RC/clean consumer全绿；旧flat路径/shim、Application→adapter、core reverse、duplicate Store owner、Admin/local ExactRef、Budget production attachment和production incoming consumer均为0；173-test行为基线、schema 2 bytes、identity/pricing、receiver、Clock/CAS/response-loss、Operation组合不变；fresh A级实现review Blocker/P1=`0/0`。

验收结果：`accepted`。十三份focused/typecheck文件实际通过`267/267`，ITEM-03 full通过`65 files / 928 tests`；exact/project strict TypeScript、write-owner、architecture、API baseline、docs与diff均通过。RC build完成，clean-installed-package consumer从仓库外候选包验证21个公开specifier全部通过。九个旧flat source/specifier、core反向边、重复Store owner、Budget production attachment与外部production incoming均为0，Model旧`domain/application/ports`目录无剩余生产文件；schema 2、digest/pricing、Clock/CAS/response-loss及Operation组合行为未变。Fresh A级实现终审Blocker/P1/P2=`0/0/0`。Model closure gate通过；下一整理前沿转入Function，不解冻029或M2。

## 8. 失败与恢复

若实现需要改变public/Port方法、schema/wire/fixture/digest、Usage状态/错误/恢复、Operation/Host/Storage、Budget产品行为、029或capability availability，立即停止并回设计。迁移中断必须恢复九个source与十二个consumer到同一旧基线，不能留下新旧双路径、partial core index或compat shim。

本刀唯一durable行为来自既有Usage Store adapter，迁移不得写真实用户数据；rollback是代码级原子恢复。runtime durable recovery、CAS、response loss与reconciliation全部沿用CTR-087既有行为，不新增migration或第二ledger。

## 9. 开工顺序

1. 冻结九个source、十二个consumer、十个target、16条内部边与173-test基线；2. 先建立Usage core Port/Application/Domain并改为repository injection；3. 迁移Store adapter与terminal adapter换向，随后迁移Budget extension；4. 原子换向全部测试consumer并删除旧路径；5. 更新current Item路径与topology/mutant；6. 跑focused→ITEM-03 full→strict/static→RC/clean consumer；7. fresh A级实现review；8. 主Session验收、同步状态并在本地main创建checkpoint；9. 跑Model closure gate，通过后才进入下一canonical module整理，M2仍冻结。
