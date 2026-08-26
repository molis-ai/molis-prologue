# WO-ITEM-05-018 Function prompt core consolidation

> 把既有ProductFunction prompt intent、builder、ResultResource持久化、ModelInput编解码/解析/resolve、policy、receipt/fact与preflight闭包归入Function module-local core。通过method-specific generic Port解除隐藏的Session/Model/attachment owner边，并收敛22个ExactRef site；除显式关闭历史宽松ref误收外，不改变accepted prompt状态机、digest、错误优先级、恢复或public能力。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-018` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 执行阻塞 | 无；fresh scoped A级设计复核`ACCEPT`，Blocker/P1/P2=`0/0/0` |
| 验收状态 | `accepted`；两轮P1测试证据纠偏后fresh scoped A级实现终审`ACCEPT`，Blocker/P1/P2=`0/0/0` |
| 直接前置 | `WO-ITEM-05-017 done/accepted`（`17c76c04`）；既有008 prompt微切片均accepted |
| 后继 | 019 prepared-attempt；020 run shell + Function flat close；M2仍冻结 |
| 迁移分类 | `机械归位 + internal Port inversion + ExactRef owner convergence`；vendor copy=`0` |
| 风险等级 | `A`：prompt body/ResultResource、builder调用、Model intent、digest、recovery/error precedence |
| 完成等级 | `功能可用 / internal_implemented`；不新增composition/public capability |

## 1. 功能与目标

017 accepted后Function剩余96个flat production source、22194行、无SCC。真实依赖顺序为`prompt 15 → prepared-attempt 75 → run shell 6`。本刀只处理第一段：1个Domain与14个Application，共15个source；下游prepared-attempt仍原位，只换两处production import。完成后prompt主链全部属于Function core，旧prompt路径、隐藏foreign owner与本地ExactRef grammar为0。

## 2. 必要背景与系统边界

本闭包已经由CTR-ITEM-05-082～095验收：fence后builder至多一次，body先写ResultResource再record，recover只读durable resource，ModelInput compile/parse/resolve、policy、receipt/fact与preflight调用顺序已冻结。它不是新功能实现，也不解冻008父页。

非目标：不搬75个prepared-attempt或run shell，不改Session/Model/attachment owner源码，不改fixture、public/package/API、composition、Host/Storage/Provider，不新增forwarding adapter或万能Session/Model Port，不改007～015状态，不进入M2。

## 3. 架构位置与调用链

```text
function/domain/prompt-intent-receipt.ts
  → function/core/domain/prompt-intent-receipt.ts
function/application/run-product-function-prompt.ts
function/application/run-product-function-prompt-{assemble,build,encode,fact,handle,
  package,parse,policy,preflight,receipt,recover,resolve,write}.ts
  → function/core/application/<same>.ts
+ function/core/ports/run-prompt-dependencies.ts
function/core/index.ts → exact named prompt projection
```

Application职责保持：base prompt负责record+post-inspect；build负责fence后builder/cache；encode负责compile→write；assemble负责build→encode；write负责ResultResource write→Session record→post-inspect；recover负责inspect→recover/read→digest；parse/resolve负责ModelInput；receipt/fact负责Domain digest；package负责assemble/resolve/receipt/fact；policy负责structured mode+timeout；preflight负责package→policy；handle负责bounded run handle。

`run-prompt-dependencies.ts`新增9个method-specific generic Port，并复用017 `PrepareInspectDependencyPort<Result>`，合计10个真实method：

| Port method | owner / 直接consumer | Function observation |
|---|---|---|
| `inspectProductFunctionPreparation` | Session Operation；build/fact/handle/package/recover/write/base | 各consumer按既有closed runtime观察run stage、prompt、outcome与refs |
| `recordProductFunctionPrompt` | Session Operation；write/base | committed operation / changed attempt ref |
| `writePromptIntent` | Session ResultResource；write | resource ref + content digest |
| `recoverPromptIntent` | Session ResultResource；recover | result opaque，仅保持throw/order |
| `readPromptIntent` | Session ResultResource；recover | Uint8Array + expected digest |
| `build` | Function attachment；build | array或`{messages}`，dense copy/freeze |
| `compileModelInputIntent` | Model core；encode | direct/ok/error兼容结果、messages/fingerprint/canonical bytes |
| `parseModelInputIntent` | Model core；parse | direct/ok/error兼容结果、messages/fingerprint |
| `resolve` | Model Application；resolve | schema/session/messages/resource bindings与fingerprints |
| `classifyModelCallTimeouts` | Model core；policy | direct/ok/error兼容，connect/idle/total |

9个新Port都以`Result=unknown` generic表示返回值，并允许方法返回`Result | PromiseLike<Result>`；factory统一`await`，因此同步值与Promise fulfilment必须产生相同的Application行为。复用的017 `PrepareInspectDependencyPort<Result>`继续保持其已冻结的Promise返回，不在本刀改写。factory使用017相同typed+unknown overload，typed injection推导具体result，运行时仍closed验证own-data method并`.call(originalHost,same payload)`保持receiver、payload、调用次数、fulfilled value identity与既有同步throw/Promise reject的coded/uncoded error映射；Promise对象identity不是Contract。不得给Result添加structural upper bound，因为accepted direct/`status:value`兼容形状由Application runtime观察；assemble/preflight/receipt不声明foreign Port，package只直接依赖inspect。现有service结构化实现Port，当前无production composition owner，不造unused adapter。

## 4. 技术逻辑

8个owner/22个ref site统一调用`kernel/core/index.ts#decodeExactRefV1`，Domain digest需要bytes时用checked encoder。合法unfrozen caller object继续允许并投影fresh frozen ref；wrong kind、extra/symbol/accessor/hidden、空/非法/超长/surrogate id和bad revision按调用点既有错误与顺序fail closed，不统一提前失败：

| 文件 | expected kind / 既有裁决 | 调用边界 |
|---|---|---|
| Domain receipt（4） | resource/session/operation/attempt；invalid=`FUNCTION_PREPARE_INPUT_INVALID` | SHA=0 |
| handle（2） | inspected operation/attempt；invalid=`RECONCILIATION_REQUIRED` | inspect已1，后续projection=0 |
| package（2） | caller operation + inspected attempt | caller operation先经`readOperationId`验证；invalid时inspect/assemble=0。inspect返回的attempt invalid时只不写cache，仍运行`assemble.persist`；assemble error优先，assemble success后missing cache才reconcile；resolve/receipt/fact=0 |
| policy（1） | output contract；invalid=`FUNCTION_NOT_EXECUTABLE/never/refresh_ref` | timeout classifier=0 |
| recover（4） | inspected operation/attempt、caller attempt、prompt resource | initial inspect=1；invalid=reconcile，recover/read=0 |
| resolve（1） | Model output session；invalid映射`MODEL_RESOLUTION_FAILED/new_operation/refresh_ref` | recover/read/parse/resolve已发生，无后续调用 |
| write（5） | initial attempt、write resource、record operation/attempt、post prompt resource | 按失败位置保持inspect/write/record/post-inspect既有调用数，失败后新调用=0 |
| base prompt（3 syntactic） | caller/post prompt resource、record operation/attempt | caller invalid=`FUNCTION_NOT_EXECUTABLE`且record/inspect=0；record ref invalid或post invalid=reconcile并保持既有已发生调用 |

Domain preimage tag、FRAME、字段顺序、prompt intent receipt/fact digest逐字节不变。builder只在fence后调用，missing durable prompt不得自动重放builder；write body后才record，recover只recover/read；compile/parse/resolve/policy保持receiver、payload、次数与错误；dispatch=0、stage/idempotency/restart/error precedence不变。

## 5. Contract

### CTR-ITEM-05-175

- **Surface：** 1 Domain + 14 Application迁入Function core；9个新增generic Port加1个复用inspect Port；core index exact named投影。无adapter、public/package/API新增。
- **输入 / 输出：** CTR-082～095既有closed input/result、builder/Session/ResultResource/Model payload、call count、cache、receipt/fact与policy逐字不变；9个新Port接受同步值或`PromiseLike`，复用inspect Port仍为Promise，typed overload仅保留具体internal result推导。
- **稳定错误：** §4八owner按现有`FUNCTION_PREPARE_INPUT_INVALID`、`FUNCTION_NOT_EXECUTABLE`、`RECONCILIATION_REQUIRED`、`MODEL_RESOLUTION_FAILED`及source error mapping；package先验证caller operation，只有inspect返回attempt invalid时才保留assemble error优先；不泄raw cause/body/path/secret。
- **Mock / 消费方：** 2个production consumer/3 edges、90个direct test consumer/424 tests同刀换向；新增prompt topology，更新两份stale Function core/prepare topology truth；foreign owner focused复核。
- **版本：** topology revision=`1`；internal generic revision=`1`；public/API/wire/schema/digest/fixture/capability不变。旧路径/shim、core foreign implementation edge、万能Port、第二decoder或调用顺序变化为breaking。

## 6. 行为与边界

Production allowlist为上述15 old/new source、`core/ports/run-prompt-dependencies.ts`、`core/index.ts`、prepared-attempt `intent.ts`与`ready.ts`仅换import。Test allowlist为14个`run-product-function-prompt*.test.ts`可增加本WO所需behavior case并换import/source path；75个`run-product-function-prepared-attempt-*.test.ts`与`run-function.test.ts`仅换import/source path。新增`governance/function-prompt-core-boundary.test.ts`；更新`item-05/function-core-boundary.test.ts`加入prompt expected set并保留016/017其余门；更新`governance/function-prepare-core-boundary.test.ts`的stale production consumer truth`94→80`，direct tests仍68。Docs allowlist为ITEM-05 README/plan/contract/behavior/本WO及主Session GOAL/roadmap。

14个prompt behavior测试必须补齐共享hostile-ref matrix：wrong kind、extra、symbol、accessor、hidden、empty/illegal/overlong/unpaired-surrogate id与bad revision覆盖8 owner/22 site；同时覆盖合法unfrozen input与fresh-frozen projection、Domain receipt/fact preimage逐字节相等。package至少固定三例：caller operation invalid时inspect/assemble=0；returned attempt invalid + assemble error时返回assemble error；returned attempt invalid + assemble success时reconcile。9个新Port逐方法或按同构组证明sync value、Promise fulfilment、receiver、原payload、调用次数、fulfilled value identity、同步throw与Promise reject映射；不得由topology source oracle替代这些行为证据。

禁止修改fixture、requirements/architecture、007～015内容/状态、Model/Session/Host/Storage/Provider source、Function adapter/public、package/API baseline/composition。75个prepared-attempt与run source除上述两处import不得改runtime逻辑。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt*.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt*.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-*.test.ts packages/sdk/test/item-05/run-function.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/{model-input-intent,model-call-timeouts}.test.ts packages/sdk/test/item-04/{operation-service,product-function-prompt-persist,prompt-intent-resource}.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 packages/sdk/test/governance/function-p0-surface.test.ts packages/sdk/test/governance/function-{prepare,prompt}-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh repository-external root>' --build-id item-05-018-function-prompt-core
node scripts/test-clean-consumer.mjs --candidate-root '<same root>' --candidate-build-id item-05-018-function-prompt-core --candidate-locator-ref '<builder locator>'
```

基线：prompt=14 files/67 tests；direct closure=90/424；ITEM-05+surface=925 tests；API digest=`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。真实Function composition尚未装配，额外production Function smoke=`N/A`；RC/21-specifier clean-installed consumer是当前门。

DoD：15旧source/specifier/shim=0；1 Domain+14 Application+1 Port存在并经core index exact投影；2 production与90 test consumer换向；core foreign public/Application/Admin/Host/Storage/Provider边=0；10个method-specific Port且无universal Port；9个新Port的sync/Promise与throw/reject parity通过；8 reader owner/22 site统一Kernel checked owner并通过共享hostile-ref matrix，legacy Admin helper/local reader=0；合法digest/调用顺序/package三分支error precedence不变；无新增SCC；API digest不变；fresh A级设计/实现review Blocker/P1=0。

验收结果（2026-08-26）：15个prompt source已归入Function core，旧source/specifier/shim、foreign implementation边、本地ExactRef grammar与重复owner均为0；2个production与90个test consumer全部换向，prepared-attempt/run production只改既定import。Prompt focused=`14 files / 316 tests`，direct closure=`90 / 673`，foreign owner=`5 / 61`，ITEM-05 full + 三项Function governance=`171 / 1184`；strict typecheck、architecture、write-owner、API baseline、docs/diff、RC builder与clean-installed 21-specifier consumer均通过。API digest保持`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`，最终RC locator=`sha256:381276c598f8832f06db7605f0ef1e3fd0800336b3a3e22f6d1f5dfbbb530cab`。9个new Port的sync/PromiseLike、coded/uncoded throw/reject、receiver/payload/count/fulfilled identity，8 owner/22 site hostile matrix、合法unfrozen→fresh frozen、Domain byte-preimage与package三分支均有可区分行为证据；fresh A级实现终审`ACCEPT`，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

若必须改变builder调用条件、body/receipt/fact digest、Session/ResultResource/Model payload、stage/idempotency/recovery、package错误优先级、public/API/fixture或foreign owner，立即退回`incomplete/blocked`。中间态不得保留old/new双路径、partial index或shim。

## 9. 开工顺序

先建9个Port并让15 source在新位置通过strict；随后逐site收敛ExactRef，更新2个production与90 test consumer；最后更新三份topology truth。focused+foreign gate稳定后跑full/static/API/RC/clean，fresh A级终审0/0后accepted并在本地main checkpoint；再设计019，不提前修改prepared-attempt runtime。
