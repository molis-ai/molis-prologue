# WO-ITEM-04-034 Generic prepared-Attempt failure and retry authorization projection

> M2 foreign Operation owner correction。现有Operation aggregate已经能表示`running + last failed(retryEligible=true)`并让foreign consumer通过`prepareAttempt.safeRetryFingerprint`显式创建下一Attempt；但唯一prepared-stage failure producer仍是Product Function专用且固定final，Operation owner也没有可在fresh service后读取当前retry authorization的窄投影。本WO只补齐generic producer与只读projection，不实现retry policy、自动advance或foreign consumer。

**Revision 4 hidden-flag proof correction：** revision 1/2/3 fresh Contract review依次=`REJECT 0/2/0`、`REJECT 0/1/1`、`REJECT 0/1/0`。revision 3错误地把new generic final branch的`retryEligible=false/final=true`外推成所有terminal failed invariant；actual accepted Operation允许terminal failed内部为`true/true`，而legacy `replayTerminal`不暴露flags。本revision保持DTO/bytes/exact key set/version逐字不变，禁止consumer从缺键推导或注入hidden retry flag；new final command闭集只约束自身首次写入，nonterminal retry flags仍只由new inspect seam显式返回。final-only optional safe `causeRef`、consumer-computed `safeRetryFingerprint`、schema/fact kind/row/state/allowlist均不变。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-04` / `ACT-ITEM-04-034` / `CTR-ITEM-04-129` / `BEH-ITEM-04-048` |
| 设计修订 | `4` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `内部完整、foreign owner correction` |
| 已满足直接前置 | `WO-ITEM-04-033`已`ready/done/accepted`；Operation aggregate/Application、retained command replay与terminal replay evidence均accepted |
| Contract review | revision 1/2/3 fresh scoped review依次=`REJECT 0/2/0`、`REJECT 0/1/1`、`REJECT 0/1/0`；revision 4 fresh A级re-review=`ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| 后继 | M2 foreign Operation consumer；不由本WO修改或声明其ready |
| 迁移分类 | `全新组装 + 复用既有owner seam`；Adeptify无可直接迁移源码，vendor copy=`0` |

## 1. 功能与目标

完成后，任何module-internal Operation consumer都能用同一owner方法关闭“尚未dispatch的prepared Attempt”：确定不可继续时走final branch，Operation与Attempt一起failed；允许显式safe retry时走retry branch，只关闭Attempt并让Operation保持running。进程丢失响应或重启后，consumer可从Operation owner读取当前retryable prepared-stage failure，按自身frozen Contract基于owner facts计算`safeRetryFingerprint`，再交给既有`prepareAttempt`创建唯一new Attempt；该值不要求等于owner返回的prior `terminalFingerprint`。

## 2. 必要背景与系统边界

保留：Operation/Attempt schema与state literals、`fail-preparation` command/fact/repository row、FIFO/lease/CAS/revision、64 Attempts上限、既有Product Function五键input/七码/error/receipt/fingerprint、existing `replayTerminal` DTO/bytes/exact key set/version、public/API/Host/composition。改变：`fail-preparation`收成generic internal producer，final branch可选保存safe cause，并增加current retryable failure inspection；consumer基于projection owner facts自行计算safe retry binding。不做：给terminal replay加`retryEligible/final`、自动retry、foreign fingerprint算法、Provider/Function选择、backoff/budget、dispatch/downstream failure projection、public facade、Runtime attachment或foreign Item实现。

## 3. 架构位置与调用链

```text
foreign M2 source / existing Product Function adapter
→ OperationApplicationService.failAttemptPreparation(closed failure fact)
→ transitionOperation(existing fail-preparation command)
→ OperationRepository single aggregate CAS + existing fail-preparation fact

fresh foreign M2 source
→ inspectRetryableAttemptFailure({schemaVersion:1,operationRef})
→ OperationRepository.get(exact id)
→ current last retryable prepared-stage failure projection
→ existing prepareAttempt({operationRef: currentOperationRef,attemptId,idempotencyKey,safeRetryFingerprint})
```

本切片属于Session module core的Domain/Application与module-local index；repository只被消费，不修改。Operation仍是唯一aggregate/fact/write owner。Product Function只能委托generic seam，不能保留第二套CAS/replay实现；foreign consumer只能持有窄service capability，不能deep import aggregate或repository。

## 4. 技术逻辑

控制顺序固定为closed decode → current aggregate/relation validation → Domain transition或只读projection → existing repository CAS/get。final与retry共享唯一failure producer，但只有final terminalize Operation；successor始终由foreign consumer显式计算safe binding后调用既有`prepareAttempt`，ITEM-04不自动retry。

## 5. Contract

### CTR-ITEM-04-129

**Surface：** module-internal `OperationApplicationService.failAttemptPreparation`与`inspectRetryableAttemptFailure`；successor复用existing `prepareAttempt`，legacy `replayTerminal`与Product Function surface逐字不变。

**输入 / 输出：** generic failure exact input与final/retry closed pair见下文；inspection exact输入为`{schemaVersion:1,operationRef}`并返回current retryable prepared-stage owner facts；successor使用accepted `prepareAttempt({operationRef,attemptId,idempotencyKey,safeRetryFingerprint})`。

**稳定错误：** `OPERATION_INVALID|OPERATION_NOT_FOUND|ATTEMPT_NOT_FOUND|REVISION_CONFLICT|INVALID_TRANSITION|IDEMPOTENCY_CONFLICT|RECONCILIATION_REQUIRED|STORAGE_CORRUPT`及既有Lease/Clock/Store safe errors。

**Mock / 消费方：** `FX-ITEM-04-127`真实Operation repository/service reopen；既有Product Function adapter；M2 foreign Operation consumer。Mock/TestKit必须与真实owner Contract同构，不得伪造retry authorization。

**版本：** design revision `4`；retry projection `1`；existing OperationTerminalProjection `1`不升版；stored schema/fact/repository/public/API/Host/composition均不升版。

#### 5.1 Generic failure command

`OperationApplicationService`新增唯一`failAttemptPreparation(input)`。input exact own enumerable data keys为：

```ts
{
  operationRef,
  attemptRef,
  errorCode,
  retryEligible,
  final,
  terminalFingerprint,
  idempotencyKey,
  causeRef?,
}
```

七个required keys加optional `causeRef`都必须是own enumerable data；optional absent与present分开判断，own `undefined`不是absent。refs/fingerprint/key沿用owner decoder；`errorCode/causeRef`是UTF-8 `1..128` bytes safe text。只允许`final=true/retryEligible=false`或`final=false/retryEligible=true`；cause只允许final pair present，retry branch必须own-key absent。before必须是exact current running Operation，`attemptRef`必须是last controlling prepared Attempt；dispatch fingerprint、resolution receipt、terminal及Usage/Result evidence必须absent/empty。

- final branch：Attempt→failed，Operation→failed，两个terminal逐字共享fingerprint/error/cause presence与value且retryEligible=false；evidence arrays为空。
- retry branch：cause own-key absent；Attempt→failed/retryEligible=true，Operation仍running且无Operation terminal/cause；evidence arrays为空。
- 两branch复用existing `kind="fail-preparation"` command、`OperationCommandFactV1`与aggregate row；不得新增fact kind、event、row、schema、codec或state enum。

为保持legacy byte compatibility，final branch cause absent时command binding payload继续是accepted `{terminalFingerprint,errorCode}`；cause present时additive为`{terminalFingerprint,errorCode,causeRef}`；retry branch为`{terminalFingerprint,errorCode,retryEligible:true,final:false}`。Domain command、Attempt/Operation terminal保存cause；existing fact以binding cause的command fingerprint持久证明same cause，不新增fact payload field/schema。same key但error/fingerprint/cause presence/value/branch drift=`IDEMPOTENCY_CONFLICT`且不写；own undefined在I/O前invalid。

existing `failProductFunctionPreparation`保留原input与七码闭集，在其closed validation后恰调用generic seam一次并固定`retryEligible:false,final:true`、始终省略cause。返回receipt、command fingerprint、错误与same-key行为逐字段/逐字节不变；不得复制generic逻辑或改Product Function API。

#### 5.2 Retryable failure inspection

新增唯一internal `inspectRetryableAttemptFailure({schemaVersion:1,operationRef})`，返回fresh deep-frozen：

```ts
{
  operationRef,
  attemptRef,
  errorCode,
  terminalFingerprint,
  retryEligible: true,
  final: false,
  usageReceiptRefs: [],
  usageReceiptDigests: [],
  resultResourceRefs: [],
}
```

它只`repository.get(operationRef.id)`一次，并要求Operation exact current/running、最后Attempt failed且retryEligible、current retained last controlling fact为relation-valid `fail-preparation`、dispatch/resolution/evidence为空。terminal Operation、已创建successor、prepared/dispatched/receiving/unknown/nonretryable Attempt或`settleAttempt`/downstream failure均`INVALID_TRANSITION`；stale=`REVISION_CONFLICT(currentRevision)`；reconciliation=`RECONCILIATION_REQUIRED`；malformed aggregate/fact/ref/evidence=`STORAGE_CORRUPT`。不latest/list/history scan，不返回absent union，不mutation/Clock/lease/Host/Provider/Usage/ResultResource I/O。

#### 5.3 Safe successor 与 terminal replay

consumer读取projection的current Operation ref、prior Attempt/error/terminal fingerprint与empty evidence等owner facts，按自己的frozen Contract计算`safeRetryFingerprint`，再用new Attempt ID/new key调用existing `prepareAttempt`。ITEM-04/aggregate只验证该fingerprint present并绑定new prepareAttempt command/fact，不要求它逐字等于prior terminal fingerprint，也不拥有foreign计算算法。成功只创建ordinal+1/revision-1 prepared Attempt；response loss或concurrency不得产生第二successor。new Attempt成为last后，old failure不再可inspect，旧Operation ref stale，same old Attempt不能再次授权。上限仍为64 Attempts，第65个零写；任一fingerprint都不是跨revision bearer。

`replayTerminal` failed arms保持CTR-128 accepted DTO、JSON bytes、own enumerable exact key set与projection version逐字不变：attempt-bound / zero-attempt cause-absent key order分别exact为`[state,operationRef,attemptRef,terminalFingerprint,errorCode,usageReceiptRefs,usageReceiptDigests,resultResourceRefs]`与`[state,operationRef,terminalFingerprint,errorCode,usageReceiptRefs,usageReceiptDigests,resultResourceRefs]`，cause present只在`errorCode`后插入既有`causeRef`。不新增`retryEligible`或`final`。accepted Operation允许terminal failed内部为`retryEligible=true,final=true`，所以foreign consumer不得从projection缺键推导默认false，也不得向fresh terminal proof注入hidden retry flag。new generic final input只允许`retryEligible=false/final=true`，这只证明该command首次写入branch，不升级legacy replay为flags proof。retry branch没有Operation terminal，其`retryEligible:true/final:false`只由本节inspection为current nonterminal failure显式返回，不能由terminal replay投影或consumer默认值伪造。

#### 5.4 Stable errors、安全与版本

closed errors：`OPERATION_INVALID|OPERATION_NOT_FOUND|ATTEMPT_NOT_FOUND|REVISION_CONFLICT|INVALID_TRANSITION|IDEMPOTENCY_CONFLICT|RECONCILIATION_REQUIRED|STORAGE_CORRUPT`加既有Lease/Clock/Store safe errors。safe context只含bounded refs/revision/digest；无正文、secret、path、raw frame、raw envelope或cause object。

design revision=`4`；prepared-Attempt retry failure projection version=`1`；existing OperationTerminalProjection保持accepted version=`1`且不升版。operation/attempt stored schema、repository codec/row、fact schema/kind、command/state literals、public/package/API Report、Host、composition与Runtime capability不升版。实现若需要改repository schema/codec/fact kind、改变`replayTerminal` DTO/key set/version、从其推导hidden flags、增加row/state/allowlist或访问foreign owner，立即停止并保持blocked。

## 6. 行为与边界

### 6.1 允许修改范围

实现/测试exact allowlist只有八条：

```text
packages/sdk/src/session/core/domain/operation-aggregate.ts
packages/sdk/src/session/core/application/operation-service.ts
packages/sdk/src/session/core/index.ts
packages/sdk/test/item-04/operation-preparation-retry.test.ts
packages/sdk/test/item-04/operation-terminal-replay-evidence.test.ts
packages/sdk/test/item-04/operation-service.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts
packages/sdk/test/fixtures/item-04/operation-preparation-retry.v1.json
```

文档/status只由协调者串行修改本WO与ITEM-04 `README.md/plan.md/contract.md/behavior.md`；roadmap/GOAL与foreign Item不在本writer范围。禁止修改Operation repository Port/adapter/codec/schema、Memory coordinator、Product Function source、Model/Provider、Rust/Host/Storage、public/package/API baseline、composition及其他Item。

## 7. 验收

### 7.1 验收案例

`FX-ITEM-04-127`必须由真实Operation service/repository与可跨factory复用的fault wrapper驱动；expected来自fixture literal/独立逐字段oracle，不从candidate receipt或case id反推：

1. generic final/retry两组合法flags与两组非法flags；final cause absent/present/value drift、retry cause拒绝、own `undefined`与bad text；before/after Operation、Attempt、terminal、revision、fact fingerprint和empty evidence逐字段验证；
2. Product Function七码每类仍只走cause-absent legacy final branch，既有fingerprint/receipt/API/error byte-compatible；terminal failed replay按§3.3两个literal key-order oracle覆盖attempt-bound/zero-attempt与cause absent/present，逐项锁定accepted own key/descriptor/JSON bytes，断言无`retryEligible/final`且projection version不变；另用accepted internal terminal `retryEligible=true,final=true` control证明consumer不能从缺键推导或注入hidden flags；
3. retry branch same/fresh service inspection、repository reopen、response loss与并发read逐字段一致，read calls exact且write/Clock/lease/external calls=0；
4. consumer以projection owner facts计算一个与prior terminal fingerprint不同的valid `safeRetryFingerprint`，ITEM-04仅验证present并绑定existing `prepareAttempt`，创建唯一new Attempt；response loss不重复创建；new Attempt后old failure/ref/Attempt均不再授权；
5. same key/same payload/cause replay0 write；error/fingerprint/cause presence/value/final-retry drift conflict0 write；cross-runtime并发只有一个CAS winner并能显式重读/replay；
6. 1..64 Attempts ordinal/revision/fact relation完整，第65个零新Attempt；
7. prepared之外、foreign/absent/stale/reconciliation、dispatched/downstream failed、nonempty/forged evidence与fact relation drift全部按closed code fail；
8. extra/symbol/accessor/sparse/throwing/revoked、optional absent vs own-undefined、bad ref/digest/error/cause/key/flags hostile decode在下一I/O前拒绝；source/export oracle确认无新fact kind/row/schema/state/allowlist/public/Host/composition。

### 7.2 验证命令

全部`cwd=/Users/yijunwang/code/prologue`、expected exit `0`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/operation-preparation-retry.test.ts \
  packages/sdk/test/item-04/operation-terminal-replay-evidence.test.ts \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc \
  --noEmit --pretty false --noEmitOnError --strict --noUncheckedIndexedAccess \
  --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames \
  --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals \
  packages/sdk/src/session/core/domain/operation-aggregate.ts \
  packages/sdk/src/session/core/application/operation-service.ts \
  packages/sdk/src/session/core/index.ts \
  packages/sdk/test/item-04/operation-preparation-retry.test.ts \
  packages/sdk/test/item-04/operation-terminal-replay-evidence.test.ts \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- \
  packages/sdk/src/session/core/domain/operation-aggregate.ts \
  packages/sdk/src/session/core/application/operation-service.ts \
  packages/sdk/src/session/core/index.ts \
  packages/sdk/test/item-04/operation-preparation-retry.test.ts \
  packages/sdk/test/item-04/operation-terminal-replay-evidence.test.ts \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  packages/sdk/test/fixtures/item-04/operation-preparation-retry.v1.json \
  docs/items/ITEM-04-session-operation-resource/README.md \
  docs/items/ITEM-04-session-operation-resource/plan.md \
  docs/items/ITEM-04-session-operation-resource/contract.md \
  docs/items/ITEM-04-session-operation-resource/behavior.md \
  docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-034.md
```

Definition of Done：revision 4 fresh A级Contract re-review已`ACCEPT 0/0/0`并解锁执行；随后focused/static/architecture/write-owner/API/docs/diff全绿，上述cause/legacy terminal exact-key/hidden-flag non-inference/consumer-computed fingerprint/positive/negative/recovery/concurrency/max64/hostile cases真实执行，fresh A级implementation review Blocker/P1=`0/0`；实际diff只含八条实现allowlist与协调者五份ITEM-04文档；最后才同步`done/accepted`并创建聚焦checkpoint。本设计阶段不stage/commit。

## 8. 失败与恢复

response loss、fresh service与repository reopen必须通过既有fact/idempotency重放收敛，不能重复创建failure或successor。并发只允许一个CAS winner；uncertain、corrupt或无法唯一证明current relation时分别进入既有reconciliation/corrupt closed error，不自动重放未知副作用。new Attempt durable后，旧Operation ref与旧failure授权立即失效。

## 9. 开工顺序

1. 按八文件allowlist实现generic final/retry producer与legacy委托。
2. 实现只读inspection，并以真实repository reopen验证recovery与concurrency。
3. 补齐consumer-computed safe successor、legacy replay exact-key/bytes与hostile decode验收。
4. 运行第7节全部定向门并完成fresh A级implementation review；只有Blocker/P1清零后才同步`done/accepted`与checkpoint。

### 9.1 停止规则与反讲

出现以下任一项立即停止：需要新增fact kind/row/schema/state/allowlist；无法用current retained `fail-preparation` fact唯一证明prepared-stage failure；cause需要新fact payload schema；legacy Product Function bytes漂移；existing `replayTerminal` DTO、key set、bytes或projection version漂移，或consumer从其推导/注入hidden flags；inspect必须查询history/latest或foreign owner；ITEM-04需要实现foreign safeRetryFingerprint算法、比较prior terminal fingerprint或增加第二授权状态；focused行为与CTR-129冲突。

反讲：Operation owner负责保存prepared-stage failure与投影可验证事实，不负责决定foreign retry binding。new generic final command只接受`retryEligible:false/final:true`，final failure可选带safe cause，cause absent时Product Function旧bytes完全不动；但existing terminal failed也可能内部是`true/true`，legacy replay既不加字段也不能证明flags。terminal consumer不得从缺键猜或注入hidden retry flag。retry failure禁止cause，并只由new inspect显式返回current nonterminal `retryEligible:true/final:false`。调用方读取current owner facts后按自己的Contract计算`safeRetryFingerprint`，ITEM-04只验证它存在并绑定new command，不要求照抄terminal fingerprint。创建下一Attempt后旧投影立即失效，整个过程没有自动retry或第二授权状态。

## 10. 验收结果

2026-08-29 已 `ready/done/accepted`。八路径交付 generic `failAttemptPreparation` 与 `inspectRetryableAttemptFailure`；Product Function 七码仍走 cause-absent legacy final；`replayTerminal` DTO/key set/bytes/version 不变且无 `retryEligible/final`。focused 7 files / 138 tests 两次全绿；fresh A 级 implementation review=`ACCEPT 0/0/2`。public/Host/composition 不变。
