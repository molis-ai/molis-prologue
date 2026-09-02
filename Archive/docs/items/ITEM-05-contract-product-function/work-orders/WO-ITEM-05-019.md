# WO-ITEM-05-019 Function prepared-attempt core consolidation

> 把既有75个ProductFunction prepared-attempt Application原子归入Function module-local core，通过method-specific generic Port解除隐藏的Model/Session owner边，并收敛20个本地ExactRef reader的45个调用点。除显式关闭历史宽松ref误收外，不改变accepted prepared-attempt状态机、持久化顺序、Model preparation、cancel/fail/reconcile或public能力。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-019` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 执行阻塞 | 无；fresh scoped A级设计复核`ACCEPT`，Blocker/P1/P2=`0/0/0` |
| 验收状态 | `accepted`；fresh scoped A级实现终审`ACCEPT`，Blocker/P1/P2=`0/0/0` |
| 直接前置 | `WO-ITEM-05-018 done/accepted`（`54f0847a`）；既有008 prepared-attempt微切片均accepted |
| 后继 | 020 run shell + Function flat close；M2仍冻结 |
| 迁移分类 | `机械归位 + internal Port inversion + ExactRef owner convergence`；vendor copy=`0` |
| 风险等级 | `A`：Session durable mutation、Model preparation、route/auth/profile、cancel/fail/recovery、ExactRef |
| 完成等级 | `功能可用 / internal_implemented`；不新增composition/public capability |

## 1. 功能与目标

018 accepted后Function剩余81个flat production source；其中75个`run-product-function-prepared-attempt-*.ts`共17114行，形成一个覆盖全部文件、最长路径15条import边/16个节点、110条唯一内部import边的弱连通DAG，循环SCC为0。`confirm`与`intent`是技术上可先迁入core的sink closure，flat consumer可直接换向且无需shim；但拆批会延长partial-core中间态，并重复consumer换向、topology truth和A级验收。本刀因此选择1:1原名原子迁移全部75个文件，而不是把“不可切分”当作事实。

闭包外只有一个production consumer：`function/application/run-function.ts`导入prepared-attempt read；测试consumer为75个同名测试加`run-function.test.ts`，合计76 files/357 tests、783条resolved import边。完成后prepared-attempt旧路径、foreign concrete implementation边与本地ExactRef grammar为0，Function只剩020拥有的6个run shell source。

## 2. 必要背景与系统边界

本闭包已由008/010/012系列微切片验收：prompt后按固定顺序完成prepared attempt、request、dispatch prepare/route/auth/header/profile、execute intent与readback；Model prepare成功/失败、Session record、cancel/fail、response loss、restart与reconcile规则均已冻结。本刀不是新功能实现，也不解冻007～015父页。

非目标：不移动或改写run shell，不改Model/Session owner源码，不改fixture、public/package/API、composition、Host/Storage/Provider，不启用任何当前不可达`execute()`，不删retry override，不进入M2。

## 3. 架构位置与调用链

```text
function/application/run-product-function-prepared-attempt-*.ts  # exact 75
  → function/core/application/<same basename>.ts
+ function/core/ports/run-prepared-attempt-dependencies.ts
function/core/index.ts → exact named prepared-attempt projection
function/application/run-function.ts → 仅prepared-read import换向
```

75个basename为：`admit,apply,attest,auth,band,belay,bind,bound,cast,cite,clamp,cleat,close,confirm,crack,dock,drop,face,fail,fold,fray,fuse,grip,halt,hem,hold,hook,intent,knot,lace,lock,look,loose,moor,note,peek,peg,pin,prep,prime,proof,quit,read,ready,record,rend,rip,rivet,route,scan,seal,seam,seat,seize,sight,slash,slide,slip,snag,snap,splice,split,stamp,stitch,stop,store,tack,tear,tie,twine,view,weld,wire,wrap,yank`。

依赖最长路径从`confirm/intent`到`cleat/loose/rend/slash/twine/yank`为15条import边/16个节点；所有现有步骤、调用顺序、cache与错误优先级原样保留，不合并行为文件。`core/index.ts`只做exact named export，core内部继续direct import具体source，不经barrel自导入。

## 4. 技术逻辑

### 4.1 Method-specific Ports

新增唯一`core/ports/run-prepared-attempt-dependencies.ts`，包含24个新语义Port；不得创建万能`prepare/execute/record` Port：

- Session Promise-only record（8）：`recordProductFunctionPreparedAttempt`、`recordProductFunctionPreparedRequest`、`recordProductFunctionDispatchPrepare`、`recordProductFunctionDispatchRoute`、`recordProductFunctionDispatchAuth`、`recordProductFunctionDispatchHeader`、`recordProductFunctionDispatchProfile`、`recordProductFunctionExecuteIntent`。
- Model sync/async（16）：`compileModelDispatchPrepare`、`dispatchPrepare.prepare`、`dispatchRoute.prepare`、`dispatchRouteAuth.prepare`、`dispatchRouteHeader.prepare`、`dispatchRouteProfile.prepare`、`compilePreparedAttemptExecuteIntent`、`compilePreparedAttemptModelCall`、`intentNetworkPrepare.prepare/execute`、`intentProfilePrepare.prepare/execute`、`networkHost.prepare`、`requestNetworkPrepare.prepare/execute`、`requestPrepare.prepare`。同名`prepare/execute`按语义拥有不同Port名。

复用现有12个method-specific Port：017的inspect/cancel/fail与018的9个prompt dependency Port。所有factory保留typed structural overload + `unknown` runtime overload；own-data callable closed validation、`.call(originalReceiver,same frozen payload)`、receiver、payload、调用次数与fulfilled value identity不变。8个Session record method保持`Promise<Result>`；16个Model method保持`Result | PromiseLike<Result>`。missing/accessor/Proxy/malformed callable在调用前稳定`RUNTIME_OPTIONS_INVALID`；coded sync throw/reject保持现有映射，uncoded/unknown保持`RECONCILIATION_REQUIRED`，`status:error` code extraction不变。

`fuse/splice/weld/seize`的`execute()`继续不可成功：若调用后返回表面success，仍为`MODEL_INPUT_INVALID`；coded failure按既有映射。不得借重组激活、删除或放宽。

### 4.2 ExactRef与控制顺序

14个`readRef` owner/39 sites加6个`readProfileRef` owner/6 sites，共20 owner/45 sites，统一消费`kernel/core/index.ts#decodeExactRefV1`；删除只服务本地decoder的别名/grammar。合法unfrozen plain ref继续canonicalize为fresh frozen ref；wrong kind、extra/symbol/accessor/hidden、empty/illegal/overlong/unpaired-surrogate id与bad revision按site fail closed。

- `belay/bound/cite/clamp/record/seat/stamp/store/wrap`：caller operation先decode，invalid=`FUNCTION_NOT_EXECUTABLE`且副作用=0；Session mutation返回的operation/attempt再decode，invalid=`RECONCILIATION_REQUIRED`，已发生mutation保留，后续inspect/cache=0。
- `confirm/proof`：inspect后decode operation/attempt，invalid=reconcile，无后续projection。
- `fail/quit`：先fail/cancel；committed operation invalid时inspect=0；随后inspect输出operation/attempt invalid时reconcile。
- `read`：peek/inspect后decode durable execute-intent operation/attempt，invalid=reconcile，Host/Model execute=0。
- `bind/dock/fuse/seize/splice/weld`：foreign prepare已经发生后decode`model-network-route-profile`，继续校验`id === mnrp:${routeKey}`与`revision === 1`；invalid=reconcile，后续persist/execute=0。

Hostile matrix必须逐个45 site证明site-specific error和调用数；profile另测route-bound id/revision mismatch。不得用topology/source oracle替代行为证据。

## 5. Contract

### CTR-ITEM-05-176

- **Surface：** 75个prepared-attempt Application迁入Function core；新增24个method-specific generic Port并复用017/018的12个method；core index exact named投影。无adapter、public/package/API新增。
- **输入 / 输出：** accepted prepared-attempt closed input/result、Model/Session payload、stage/revision、cache、call count与return identity不变；Session record Promise-only，Model method支持sync/PromiseLike。
- **稳定错误：** callable invalid=`RUNTIME_OPTIONS_INVALID`；coded/uncoded throw/reject、status-error、caller/mutation/inspect/profile ref按§4既有Function/Model/reconcile映射；不泄raw cause/body/path/secret。
- **Mock / 消费方：** 1个production consumer/1 edge与76个direct test consumer/357 tests同刀换向；foreign Model/Session owner focused复核；run shell不改。
- **版本：** topology/internal generic=`1`；public/API/wire/schema/digest/fixture/capability不变。旧路径/shim、万能Port、第二decoder、foreign concrete implementation边、execute激活或状态/错误顺序漂移为breaking。

## 6. 行为与边界

75个实现存在不同co-change signature，全部1:1迁移；不趁本刀合并微文件。`function/domain/retry-override.ts`虽无production importer，但仍由accepted CTR-017、F-02、blocked WO-010、测试和fixture拥有，因此019不得删除；020必须在“迁入core”与“先修改Contract后有证据删除”之间显式裁决。

Production allowlist：75 old/new prepared-attempt source、`core/ports/run-prepared-attempt-dependencies.ts`、`core/index.ts`、`application/run-function.ts`仅换prepared-read import。Test allowlist：75个同名测试可补本WO Port/ExactRef行为证据，`run-function.test.ts`只换import；新增`governance/function-prepared-attempt-core-boundary.test.ts`；更新`item-05/function-core-boundary.test.ts`和prepare/prompt两份boundary的stale consumer truth。Docs allowlist：ITEM-05 README/plan/contract/behavior/本WO与主Session GOAL/roadmap。

迁移后prepare boundary的core外production consumers=`5`、direct tests=`68`；prompt boundary的core外production consumers=`0`、direct tests=`90`；prepared boundary为75 Application、1 production consumer、76 direct tests、24 new+12 reused methods。禁止修改fixture、requirements/architecture、007～015内容/状态、foreign owner、Function adapter/public、package/API baseline/composition以及run shell runtime。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-*.test.ts packages/sdk/test/item-05/run-function.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/{dispatch-prepare-intent,dispatch-prepare,dispatch-route-prepare,dispatch-route-auth-prepare,dispatch-route-header-prepare,dispatch-route-profile-prepare,prepared-attempt-execute-intent-bound,prepared-attempt-execute-intent,prepared-attempt-intent-network-prepare,prepared-attempt-intent-profile-prepare,prepared-attempt-model-call,prepared-attempt-network-host-prepare,prepared-attempt-request-prepare,model-core-boundary}.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/{operation-service,preparation-fail-cas,preparation-inspect,product-function-dispatch-auth,product-function-dispatch-header,product-function-dispatch-prepare,product-function-dispatch-profile,product-function-dispatch-route,product-function-execute-intent,product-function-prepared-attempt,product-function-prepared-request}.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 packages/sdk/test/governance/function-p0-surface.test.ts packages/sdk/test/governance/function-{prepare,prompt,prepared-attempt}-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh repository-external root>' --build-id item-05-019-function-prepared-attempt-core
node scripts/test-clean-consumer.mjs --candidate-root '<same root>' --candidate-build-id item-05-019-function-prepared-attempt-core --candidate-locator-ref '<builder locator>'
```

基线：prepared+run=`76 files / 357 tests`；ITEM-05 + existing三项governance=`171 / 1184`；API digest=`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。真实Function composition尚未装配，额外production smoke=`N/A`；RC/clean-installed 21-specifier consumer是当前production门。

行为验收至少覆盖：16个Model Port的sync/PromiseLike/receiver/frozen payload/count/fulfilled identity/coded+uncoded throw/reject；8个Session record Port的Promise/receiver/payload/count/fulfil/reject；20 owner/45 ref site hostile matrix、合法unfrozen→fresh frozen与profile route binding；cancel/fail、response-loss/restart、不可达execute与现有状态机不变。

DoD：75旧source/specifier/shim=0；75 Application+1 Port存在并经core index exact投影；1 production与76 test consumers换向；24 new+12 reused method-specific dependency method且无universal Port；core foreign public/Application/Admin/Host/Storage/Provider边=0；20 reader owner/45 site统一Kernel checked owner；合法调用顺序/error/digest/cache/idempotency/restart不变；新增SCC=0；API digest不变；fresh A级设计/实现review Blocker/P1=0。

验收结果（2026-08-26）：75个prepared-attempt Application与24个new dependency Port已归Function core，旧source/specifier/shim、foreign concrete implementation边、本地ExactRef grammar与新增SCC均为0；1个production与76个test consumer全部换向，run shell只改prepared-read import。Focused=`76 files / 985 tests`，Model foreign=`14 / 166`，Session foreign=`11 / 124`，ITEM-05 full + 四项Function governance=`172 / 1817`；strict typecheck、architecture、write-owner、API baseline、docs/diff、RC builder与clean-installed 21-specifier consumer均通过。API digest保持`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`，最终RC locator=`sha256:113910d215b57270152dcb860efe18cb397127da1fc87083840c175b5175debb`。628个新增行为case覆盖45-site hostile ref、profile binding、8个Session与16个Model method的receiver/payload/count/result/error及不可达execute；fresh A级实现终审`ACCEPT`，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

若必须改变Model/Session payload或return shape、状态机、stage/revision、cancel/fail/reconcile、错误优先级、fixture/public/API或foreign owner，立即退回`incomplete/blocked`。中间态不得保留old/new双路径、partial index或shim。

019 accepted后必须精确剩余6个flat source：`application/{run-function,run-product-function-begin,run-product-function-fence}.ts`、`domain/{function-run,retry-override}.ts`、`ports/run-function.ts`。它们的Port inversion、ExactRef、retry-override裁决与最终flat closure只归020；019除run-function prepared-read import外不得修改。

## 9. 开工顺序

先建立24个新Port并让75个source在新位置通过strict；随后按DAG从`confirm/intent`向外迁移内部import，在同一工作树原子换向1个production与76个test consumer，不保留可提交的partial-core中间态。再收敛20 owner/45 ref site并补齐Port/ExactRef行为证据，最后更新四份topology truth。focused与foreign gate稳定后跑Function full、static/API、RC/clean，fresh A级实现终审Blocker/P1清零后accepted并在本地main checkpoint；再设计020，不提前修改run shell runtime。
