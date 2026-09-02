# WO-ITEM-05-020 Function run shell core consolidation and flat closure

> 把Function最后三个run Application、一个run Domain和一个run Port归入module-local core，建立四个method-specific dependency Port，收敛三个本地ExactRef reader的13个调用点；显式退役零production consumer且已被ProductFunction compiler覆盖的旧retry-override classifier。除关闭历史宽松ref误收外，不改变accepted run/begin/fence状态机、调用顺序、错误映射、public/API或M2能力。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-020` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 执行阻塞 | 无；fresh scoped A级设计复核最终`ACCEPT`，Blocker/P1/P2=`0/0/0` |
| 验收状态 | `accepted`；fresh scoped A级实现终审最终`ACCEPT`，Blocker/P1/P2=`0/0/0` |
| 直接前置 | `WO-ITEM-05-019 done/accepted`（`253bcaab`）；既有008 run/begin/fence微切片均accepted |
| 后继 | Function closure gate；Session module-local core cleanup；M2仍冻结 |
| 迁移分类 | `机械归位 + internal Port inversion + ExactRef owner convergence + obsolete internal classifier retirement`；vendor copy=`0` |
| 风险等级 | `A`：Host execute、Session durable mutation/lease、reconciliation、ExactRef、accepted internal Contract retirement |
| 完成等级 | `internal_implemented`；当前无production importer/composition，不新增public capability |

## 1. 功能与目标

019 accepted后Function只剩6个flat production source、1068行且循环SCC为0：`application/{run-function,run-product-function-begin,run-product-function-fence}.ts`、`domain/{function-run,retry-override}.ts`、`ports/run-function.ts`。本刀把真实run闭包的5个source按原名归入`function/core/`，以窄Port替代Function core对foreign owner具体实现形状的隐式依赖，并让全部Function flat `application/domain/ports` production path清零。

`domain/retry-override.ts#classifyFunctionRetryOverrideV1`无public export、无production importer，唯一消费者是自己的测试和fixture；ProductFunction compiler已在`core/domain/product-function.ts`独立拥有真实`retryOverrides` closed-array validation、fingerprint和definition行为。它不是WO-010 linked retry patch的生产依赖。继续迁入core只会保留第二个不参与产品调用链的validator owner，因此本刀显式将CTR-017标为historical/superseded，删除该source/test/fixture；F-02和未来WO-010继续由ProductFunction compiler及其retry patch Contract拥有，不删除产品能力。

## 2. 必要背景与系统边界

三个Application已经由008-BEGIN、008-FENCE及run leftover验收：begin先取得Session run lease再inspect committed Operation，fence先提交builder invocation fence再inspect，run先读取durable prepared-attempt/execute-intent再调用一次Model network Host execute。response loss或返回值无法验证时进入`RECONCILIATION_REQUIRED`，不得自动重放。

非目标：不修改Session/Model/Host owner，不改变lease、stage、digest、timeout或prepared-attempt语义，不新增real composition/public/package export，不解冻007～015或WO-010，不实现retry/replay，不创建兼容shim、空目录或第二validator。

## 3. 架构位置与调用链

```text
function/application/run-function.ts                 → function/core/application/run-function.ts
function/application/run-product-function-begin.ts   → function/core/application/run-product-function-begin.ts
function/application/run-product-function-fence.ts   → function/core/application/run-product-function-fence.ts
function/domain/function-run.ts                       → function/core/domain/function-run.ts
function/ports/run-function.ts                        → function/core/ports/run-function.ts
+ function/core/ports/run-function-dependencies.ts
function/core/index.ts → exact named run projection
```

调用链保持：`run caller → Function run Application → prepared-attempt read Port → Model network execute Port → open/receipt projection`；`begin/fence caller → Function Application → Session mutation Port → Function inspect Port → frozen result`。core只依赖Kernel与本模块core，不deep import Model/Session Application或public实现。

## 4. 技术逻辑

### 4.1 Method-specific Ports

新增唯一`core/ports/run-function-dependencies.ts`，冻结四个类型层Promise-only method-specific generic Port；每个接口均为`<Result = unknown>`并返回`Promise<Result>`：

- `RunBeginDependencyPort<Result = unknown>.beginProductFunctionRun(payload): Promise<Result>`；
- `RunReleaseDependencyPort<Result = unknown>.releaseProductFunctionRunLease(payload): Promise<Result>`；
- `RunFenceDependencyPort<Result = unknown>.fenceProductFunctionBuilderInvocation(payload): Promise<Result>`；
- `RunModelNetworkExecuteDependencyPort<Result = unknown>.execute(payload): Promise<Result>`。

begin/fence继续复用017的`PrepareInspectDependencyPort`。三个Session method与inspect保持own-data callable，调用时`this === operation`；Model seam保持现有`modelNetwork.execute` lookup grammar（当前允许继承/accessor method），调用时`this === modelNetwork`。所有调用保持frozen payload、精确键序、一次调用与fulfilled value identity。返回类型只声明Promise；现有`await`对契约外同步成功值的运行时容忍保持，不新增检测或错误分支。同步throw与Promise rejection继续按既有coded/uncoded规则映射。begin/fence factory dependency invalid继续抛`RUNTIME_OPTIONS_INVALID`；run/modelNetwork invalid继续抛`FUNCTION_NOT_EXECUTABLE`。不得把Session与Model factory grammar强行统一。

三个factory都必须保留typed structural overload + `unknown` runtime overload，不能只在runtime guard中引用Port：begin的typed `operation`组合begin/release/inspect三个generic Port；fence组合fence/inspect；run组合prepared-attempt read所需既有dependency shape与Model execute Port。typed overload只建立静态边，不复制foreign receipt/result类型，不改变runtime lookup与receiver。

### 4.2 ExactRef与副作用顺序

三个reader、13个production site统一使用`kernel/core/index.ts#decodeExactRefV1`，删除`validateExactRef` Admin依赖与本地宽松`readRef/copyRef` grammar。合法unfrozen plain ref canonicalize为fresh frozen ref；wrong kind、extra/symbol/accessor/hidden、empty/illegal/overlong/unpaired-surrogate id与bad revision fail closed。

- run共9 site：caller `operationRef:operation` 1个；execute snapshot的`attemptRef:attempt`、`ref:model-network-preparation`、`credentialRef:credential`、`sandboxLeaseRef:sandbox-lease`、`policyReceiptRef:policy-receipt`、`effectRef:effect`、`dispatchFenceRef:dispatch-fence`共7个；returned optional `dispatchReceiptRef:model-network-dispatch` 1个。前8个在prepared read之前decode，任一invalid=`FUNCTION_NOT_EXECUTABLE`且read=0、execute=0；returned receipt在execute之后decode，invalid=`RECONCILIATION_REQUIRED`且execute=1、不重放。
- begin/fence：不得在Session owner前预先decode caller ref，保持现有mutation-first顺序；mutation返回的committed operation/attempt refs再decode，invalid=`RECONCILIATION_REQUIRED`，已发生mutation保留，inspect=0。begin release继续把caller raw operationRef交给Session owner，不新增Function-side grammar或preflight。

hostile matrix必须覆盖全部13 site的error与调用次数；不得用source/topology oracle代替这些行为证据。

### 4.3 Retry classifier retirement

CTR-ITEM-05-017保留为历史accepted事实；只有020 accepted时才把current状态切换为`retired/superseded by ProductFunction definition compiler`并删除`function/domain/retry-override.ts`、`retry-override.test.ts`和`retry-override.v1.json`。`core/domain/product-function.ts`的`RETRY_OVERRIDES`、`parseRetryOverrides`、canonical definition bytes/fingerprint和既有测试不改。历史accepted WO-006-D与审计记录保留历史路径；current README/plan/contract/behavior/GOAL/roadmap在accepted checkpoint中原子切换目标态。

## 5. Contract

### CTR-ITEM-05-177

- **Surface：** 五个run production source迁入Function core；新增四个method-specific generic dependency Port；core index exact named投影；020 accepted时CTR-017内部classifier退役。无adapter、public/package/API新增。
- **输入 / 输出：** accepted run/begin/release/fence closed input/result、Session/Model payload、stage、lease、digest、timeout、call count与return identity不变。四个foreign method为Promise-only；同步成功不是新Contract。
- **稳定错误：** factory callable invalid按§4.1；caller/execute/returned ref按§4.2；coded/uncoded throw/reject、status malformed与response loss继续按既有Function/reconcile映射；不泄raw cause/body/path/secret。
- **Mock / 消费方：** 五个source当前外部production importer=`0`，闭包内部有3条source import边；93个surviving direct-import tests（ITEM-05 92、ITEM-03 1）换向，另删除1个classifier test，共94个test path；ITEM-04十二个Session owner regression只运行不改。无真实composition新增。
- **版本：** topology/internal generic=`1`；public/API/wire/schema/digest/产品fixture/capability不变。旧path/shim、万能Port、第二decoder、retry classifier复活、foreign concrete implementation边或状态/错误顺序漂移为breaking。

020 accepted后CTR-ITEM-05-017不再是current production Contract。它的三字面仍是ProductFunction definition `retryOverrides`允许集合，但单元素classifier surface、独立fixture和独立错误结果不再构成产品实现要求。

## 6. 行为与边界

Production allowlist：五个old/new run source、`core/ports/run-function-dependencies.ts`、`core/index.ts`，并删除旧retry classifier source。93个surviving direct test由以下确定性查询冻结，结果必须为ITEM-05 92、ITEM-03 1；其中run/begin/fence三份测试允许补Port/ExactRef断言，其余90份只许import-path迁移。另删除`retry-override.test.ts`与fixture，合计94个test path。ITEM-04 owner regression精确为`product-function-{builder-fence,dispatch-auth,dispatch-header,dispatch-prepare,dispatch-profile,dispatch-route,execute-intent,prepared-attempt,prepared-request,prompt-persist,run-begin,run-lease}.test.ts`，只运行不改。新增`governance/function-run-core-boundary.test.ts`；修改`function-prepare-core-boundary.test.ts`的core外production consumer事实（实现前查询为5，移除四个run importer后必须为1）与`function-prepared-attempt-core-boundary.test.ts`的计数`1→0`；`function-prompt-core-boundary.test.ts`只运行不改。`item-05/function-core-boundary.test.ts`只把六个run core source加入aggregate `CORE_SOURCES` membership，不承载本WO行为或reverse-import oracle。Docs allowlist：ITEM-05 README/plan/contract/behavior/本WO与主Session GOAL/roadmap。

```bash
rg -l 'src/function/(application/run-function|application/run-product-function-begin|application/run-product-function-fence|domain/function-run|ports/run-function)\.js' packages/sdk/test | sort
```

Core index exact projection：value=`createProductFunctionRun`、`createProductFunctionRunBegin`、`createProductFunctionRunFence`、`PRODUCT_FUNCTION_RUN_EXECUTE_KEYS`、`isProductFunctionRunOpenStatusV1`；types=`ProductFunctionRunBeginOutcomeV1`、`ProductFunctionRunBeginErrorV1`、`ProductFunctionRunBeginResultV1`、`ProductFunctionRunReleaseResultV1`、`ProductFunctionRunBeginValueV1`、`ProductFunctionRunBeginPort`、`ProductFunctionRunFenceResultV1`、`ProductFunctionRunFenceValueV1`、`ProductFunctionRunFencePort`、`ProductFunctionRunOpenStatusV1`、`ProductFunctionRunOpenV1`、`ProductFunctionRunValueV1`、`ProductFunctionRunResultV1`、`ProductFunctionRunPort`及四个dependency Port。`ProductFunctionRunOpenV1`只从Domain投影一次；不向Function public或package public新增export。

禁止修改requirements/architecture、历史accepted WO、007～015/WO-010内容或状态、foreign owner源码、Function adapter/public、package/API baseline、composition以及ProductFunction compiler runtime。若测试证明compiler未覆盖CTR-017真实生产需求，立即停止退役并把classifier迁入core，不得为通过测试弱化requirement。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-function.test.ts packages/sdk/test/item-05/run-product-function-begin.test.ts packages/sdk/test/item-05/run-product-function-fence.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-port.test.ts packages/sdk/test/item-04/product-function-{builder-fence,dispatch-auth,dispatch-header,dispatch-prepare,dispatch-profile,dispatch-route,execute-intent,prepared-attempt,prepared-request,prompt-persist,run-begin,run-lease}.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 packages/sdk/test/governance/function-p0-surface.test.ts packages/sdk/test/governance/function-{prepare,prompt,prepared-attempt,run}-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh repository-external root>' --build-id item-05-020-function-run-core
node scripts/test-clean-consumer.mjs --candidate-root '<same root>' --candidate-build-id item-05-020-function-run-core --candidate-locator-ref '<builder locator>'
```

020开工前基线为ITEM-05 + 四项Function governance=`172 files / 1817 tests`，API digest=`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。真实Function composition尚未装配，production composition smoke=`N/A`；direct behavior与Session/Model owner regression证明run内部行为，RC/clean-installed 21-specifier consumer只证明安装包、API baseline与禁止deep import，不声称执行Function主链。

DoD：五个run source进入core且旧路径/shim=0；四个method-specific dependency Port与existing inspect seam成立；三个reader/13 ref site统一Kernel checked owner；旧retry classifier source/test/fixture与current Contract claim清零，ProductFunction compiler和F-02能力保持；Function flat application/domain/ports production file=0；core reverse/foreign Application deep import/Admin ref dependency/第二decoder/新增SCC=0；行为、error、call order与API digest不变；fresh A级设计和实现review Blocker/P1=0。

验收结果（2026-08-26）：五个run source与四个new+一个reused dependency Port已归Function core，旧run/retry source、test/fixture、shim与Function flat production path为0；93个surviving direct test完成换向。13个ExactRef site以143次hostile candidate调用和3条unfrozen→fresh frozen流验证，四个Port的own/inherited/accessor grammar、receiver、exact frozen payload、调用次数、同步成功容忍、fulfilled identity及sync throw/Promise rejection映射均通过。Focused run+aggregate+run governance=`5 files / 41 tests`，foreign ITEM-03/04=`13 / 99`，ITEM-05 + 六项Function governance=`172 / 1823`；strict typecheck、architecture、write-owner、API baseline、docs/diff、RC build与clean-installed 21-specifier consumer全绿。API digest保持`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`，RC locator=`sha256:f5ce3a28127aead127605996db5b7bb78e4e8ec65d02fcae39fe5deb63808239`；fresh实现终审`ACCEPT`，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

若必须改变public/Port Contract、ProductFunction compiler、Session/Model payload、lease/stage、Host dispatch、reconcile、wire/schema/digest或foreign owner，立即退回`incomplete/blocked`。中间态不得提交old/new双路径、partial index或shim。Session mutation或Host execute已经发生但返回值不可验证时保留既有事实并reconcile，不通过重试掩盖response loss。

020 accepted后Function module core只证明`internal_implemented` closure；不因此声称M2、public、composed或consumer-proven。下一步转入Session cleanup，不回头扩展Function新功能。

## 9. 开工顺序

先冻结direct consumers、三条调用链与13-site行为基线；建立四个Port并迁五个source，同一工作树原子换向全部真实consumer且不保留shim。随后统一ExactRef owner、补hostile/call-order证据，再按§4.3退役classifier并跑ProductFunction compiler回归。最后关闭Function flat/topology truth，跑focused、foreign、Function full、static/API、RC/clean与fresh A级实现终审；Blocker/P1清零后accepted并在本地main创建聚焦checkpoint，才进入Session清理。
