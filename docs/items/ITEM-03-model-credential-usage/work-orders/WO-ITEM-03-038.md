# WO-ITEM-03-038 Model Resolution bundle-first replay

> `WO-ITEM-03-037` 的 Model owner correction。它只消费 `WO-ITEM-06-018` 已冻结的 Admin durable same-key read，令 operation-scoped ordinary `resolve` 与 historical replay 共用 original frozen bundle；不修改 Admin、public API、schema 或 dispatch authority。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-03` / `ACT-ITEM-03-038` / `CTR-ITEM-03-094` / `BEH-ITEM-03-058` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| 执行门 | `WO-ITEM-06-018` implementation `done/accepted`（`06fd91d6`）；actual-export preflight match；fresh scoped A级Contract review=`ACCEPT 0/0/3` |
| 风险 / Milestone / 完成等级 | `A`：durable replay、idempotency、credential revalidation、recovery / `M2` / Model Resolution core=`internal_implemented` |
| 直接前置 | `WO-ITEM-03-029` `done/accepted`；`WO-ITEM-06-018` `ready/done/accepted` |
| 后继 DAG | `06-018 → 03-038`；`04-034 + 03-038 → 03-037 → 05-021 → 01-026`，其中06/04可并行 |
| 迁移分类 | `全新实现`；vendor copy=`0` |

## 1. 功能与目标

当同一operation-scoped Model resolution因response loss、restart或retry再次出现时，Model先读original Admin frozen bundle。present使用original model/purpose/provider snapshots与historical refs，同时重新检查current Credential exact ref/state/provider relation；requirements继续对original frozen Model capabilities与frozen Provider descriptor执行existing `assertRequirementMatch`。absent才读取current catalog/purpose并首次freeze。

保留：legacy/session-scoped `resolve`、`prepareUse`的current credential/attachment与BEH-034安全语义，existing receipt/digest算法，public/package/API Report/composition均不变。改变：operation-scoped ordinary `resolve`改为bundle-first，并新增Model-internal historical `replayByKey`。非目标：不改Admin实现；不新增row/table/column/schema/ledger/cache/source/state machine；不读Session/Host；不授权`prepareUse`、Provider、Network、Usage、Resource或dispatch；不证明“bundle freeze之后的历史resolve曾成功”。

## 2. 必要背景与系统边界

直接前置`WO-ITEM-03-029`、`WO-ITEM-06-018`均`done/accepted`。本切片只消费 Admin `readBundleByCommandKey` 三键 seam；Admin owner、public/composition、Host/Session、schema 均在边界外。Credential 没有 capabilities 字段。

## 3. 架构位置与调用链

```text
operation-scoped resolve / replayByKey
→ ModelResolutionFreezePort.readByCommandKey
   → captured AdminFreezeService.readBundleByCommandKey({sessionRef,operationId,idempotencyKey})
   → absent | present(historical receipt)
→ Model core closed revalidation
→ ordinary present: Credential.inspect + assertRequirementMatch
→ ordinary absent: current catalog/purpose → freeze
```

## 4. 技术逻辑

operation-scoped ordinary resolve 先 one-get Admin derived row。present 用 stored historical refs 重证 selection/requirements/purpose 并投影 original receipt；absent 才走 current catalog/purpose→freeze。historical `replayByKey` 在 absent 时禁止 current fallback。

## 5. Contract

### 2.1 Model Port与adapter

`ModelResolutionFreezePort`新增Model-owned `readByCommandKey`。input required keys恰为：

```text
sessionRef,operationRef,selection,requiredCapabilities,idempotencyKey
```

`operationRef`必须present。result closed union恰为：

```text
{ kind:"absent" }
{ kind:"present", bundle, historicalSessionRef, historicalOperationRef,
  capabilityContextDigest }
```

factory构造Model freeze adapter时capture `WO-ITEM-06-018` 的 `AdminFreezeService.readBundleByCommandKey`与original receiver；每次只向Admin传exact三键`sessionRef`、`operationId=operationRef.id`、`idempotencyKey`。不得传current operation revision或让Admin替Model验证selection/requirements/purpose。

raw `present`必须先经closed projection、existing bundle codec/integrity与detached/deep-frozen copy，再做Model relation验证：

1. 从stored receipt取得historical `sessionRef`、historical `operationRef`及stored capability digest；session exact一致，operation id一致，revision允许与incoming current operationRef不同。
2. exact selection必须逐字等于frozen sole model ref；purpose selection必须由frozen purpose snapshot唯一重建、等于incoming purpose且指向同一frozen model ref。
3. 使用stored historical sessionRef/operationRef、incoming selection与incoming requiredCapabilities，调用existing canonical requirement/capability digest算法重新计算；结果必须byte-equal stored capability digest。该digest包含historical exact operation revision。
4. bundle refs/fingerprints、purpose cardinality、selection、requirements或digest任一漂移，真实Admin `present`路径稳定映射`IDEMPOTENCY_CONFLICT`。Admin storage corrupt/unavailable/uncertain、malformed/unknown raw result映射`RECONCILIATION_REQUIRED`，不得改写为absent。

Model core不信任adapter：它对detached result再次closed decode，并重复核对historical scope、exact selection / unique purpose relation、capability digest与bundle receipt。hostile/fake Port返回的relation mismatch只能`RECONCILIATION_REQUIRED`，不能当作真实owner conflict、不能继续credential或current resolve；focused test必须分别覆盖adapter真实drift与fake Port mismatch。

### 2.2 operation-scoped ordinary `resolve`

closed input与expected-session guard完成后，operation-scoped `resolve` exact控制顺序为：

```text
freeze.readByCommandKey
├─ absent  → current model catalog / purpose binding → freeze
└─ present → original frozen model / purpose snapshots；current catalog/purpose/freeze = 0
→ Credential.inspect（current exact ref/state/provider relation）
→ assertRequirementMatch（original frozen Model capabilities + frozen Provider descriptor）
→ project receipt with historicalSessionRef/historicalOperationRef
```

present路径必须以stored historical operationRef投影`ModelResolutionReceiptV1`，不得以incoming current operation revision改写receipt；因此same key、same command在new Attempt或Operation current revision变化后仍与original frozen command逐字段、`receiptDigest` byte-identical。incoming selection/requirements只是重证original command，不能覆盖stored facts。

absent才允许按BEH-034读取current exact model/purpose并调用existing `freeze`；row present不得回到current resolve。present但current Credential为`REAUTH_REQUIRED|CREDENTIAL_UNAVAILABLE`时保留原错误，fresh Attempt可用same base resolution key重读同一bundle；credential恢复后重新inspect并成功。Credential没有capabilities字段，只重验exact ref/state/provider relation；requirements mismatch与本Contract中的capability drift只指original frozen Model capabilities/frozen Provider descriptor关系，不指Credential字段。ordinary `prepareUse`继续current credential/attachment relation与frozen Model/Provider capability验证，不接受038 historical result作为授权。

ordinary session-scoped `operationRef=absent`分支不消费06-018三键seam并保持legacy行为；03-037只使用operation-scoped分支。

### 2.3 internal historical `replayByKey`

`ModelResolutionService` exact method set扩为`resolve,replayByKey,prepareUse`。`ReplayModelResolutionByKeyInputV1` required keys恰为`schemaVersion,sessionRef,operationRef,selection,requiredCapabilities,idempotencyKey`且operation-scoped；复用closed Resolve parser/copy与expected-session guard，调用同一`freeze.readByCommandKey`一次。

- `absent`返回closed absent；不得fallback current catalog/purpose、ordinary `resolve`或freeze。
- `present`完成与ordinary present路径相同的Model-core relation revalidation，然后只从original bundle与historical refs投影byte-identical receipt。
- 不调用Credential inspect、`prepareUse`、attachment、catalog、purpose、freeze、Clock或dispatch dependency；只对original frozen Model/Provider facts重证requirements relation。
- corrupt/uncertain/unavailable/fake-port mismatch只返回`RECONCILIATION_REQUIRED`。

038只恢复historical context。bundle commit早于credential inspect，因此caller仍必须用Operation owner proof区分resolution-bearing terminal；bundle存在不能证明历史resolve成功。03-037仅在terminal proof需要non-null resolution binding时使用本方法，并逐字核对`modelRef/source/resolutionReceiptDigest`。

## 6. 行为与边界

| 场景 | calls / 结果 |
|---|---|
| ordinary scoped、row absent | readByKey=1，current catalog/purpose各按selection所需，freeze=1，credential inspect=1；首次结果 |
| freeze response loss后row present | readByKey=1，catalog/purpose/freeze=0，credential inspect=1；original receipt |
| retry、current catalog revision/tombstone/purpose drift | readByKey=1，catalog/purpose/freeze=0；仍用original snapshots |
| retry、credential仍不可用 | readByKey=1，credential inspect=1；same retryable credential error |
| retry、credential已恢复 | readByKey=1，credential inspect=1；original context成功，prepareUse仍另行current检查 |
| historical replay present | readByKey=1；catalog/purpose/freeze/credential/prepareUse/dispatch=0 |
| historical replay absent/corrupt/unavailable/uncertain | readByKey=1；无second read、无current fallback；absent或reconciliation |
| ordinary resolve absent | readByKey=1；合法进入current catalog/purpose→freeze，再current Credential inspect |
| ordinary并发freeze尚未可见、read absent | 每个caller readByKey=1并各自合法进入current reads→freeze；owner裁决同command applied/replayed或different command conflict；不得提前reconciliation |
| historical并发freeze尚未可见、read absent | readByKey=1；current catalog/purpose/freeze/credential=0；只返回absent/reconciliation，可显式later replay |
| ordinary resolve present/invalid | present使用original facts；invalid只conflict/reconciliation，均不得fallback current resolve |
| selection/requirements/purpose relation drift | real adapter=`IDEMPOTENCY_CONFLICT`；fake Port mismatch=`RECONCILIATION_REQUIRED`；其余calls=0 |

same-key并发reads都是只读且不新增authority。仅internal historical `replayByKey`在freeze commit尚不可见而得到absent时返回absent/reconciliation，并可由caller显式same-key later read；它不得自动current resolve。ordinary `resolve`读取absent时始终按本Contract继续current catalog/purpose→`freeze`，即使另一并发writer正在首次freeze；same-command winner/replay与different-command conflict由existing freeze/idempotency owner裁决，Model不得抢先把ordinary absent改成reconciliation。same key + different session或operation id由Admin稳定conflict；same id但current operation revision漂移由Model用historical revision重算stored digest并允许original replay；different selection/requirements稳定conflict。所有successful结果必须fresh detached/deep-frozen，不能暴露Store或adapter alias。

### 6.1 Implementation allowlist

仅允许以下10路径；Admin owner已由06-018实现，本WO不得修改Admin：

```text
packages/sdk/src/model/core/ports/model-resolution.ts
packages/sdk/src/model/core/domain/resolution.ts
packages/sdk/src/model/core/application/resolve-model.ts
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/adapters/model-resolution-freeze.ts
packages/sdk/test/item-03/model-resolution.test.ts
packages/sdk/test/item-03/model-resolution-adapters.test.ts
packages/sdk/test/item-03/model-resolution-p0-api.test.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
packages/sdk/test/fixtures/item-03/model-resolution-replay-v1.json
```

禁止Admin、Function、Session、Host/Rust、composition、public/package/API/governance及scanner exemption。若06-018 accepted actual export不能在本allowlist内满足三键read、original receipt/historical scope projection，停止并保持`incomplete/blocked`；不能复制Admin owner或加第二ledger。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-resolution.test.ts packages/sdk/test/item-03/model-resolution-adapters.test.ts packages/sdk/test/item-03/model-resolution-p0-api.test.ts packages/sdk/test/item-03/model-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/model/core/ports/model-resolution.ts packages/sdk/src/model/core/domain/resolution.ts packages/sdk/src/model/core/application/resolve-model.ts packages/sdk/src/model/core/index.ts packages/sdk/src/model/adapters/model-resolution-freeze.ts packages/sdk/test/item-03/model-resolution.test.ts packages/sdk/test/item-03/model-resolution-adapters.test.ts packages/sdk/test/item-03/model-resolution-p0-api.test.ts packages/sdk/test/item-03/model-core-boundary.test.ts packages/sdk/test/fixtures/item-03/model-resolution-replay-v1.json
```

Security/idempotency/crash/recovery/concurrency适用并按上文验证。Migration/rollback=`N/A`；Host/real network=`N/A`。Performance：O(1) owner key read、bounded decode、无scan/list/latest；“无current fallback”只适用于historical replay及ordinary present/invalid，ordinary absent合法首次resolve。

## 8. 失败与恢复

response loss 与 restart 只依赖 existing immutable Admin row；historical `replayByKey` 在 absent/corrupt/unavailable 时不得 current fallback。ordinary absent 含并发未可见 freeze 仍走 current catalog/purpose→freeze，由 Admin freeze/idempotency owner 裁决。

## 9. 开工顺序

页首 `ready / ready`。在十路径 allowlist 内实现；Admin 不得修改。gates 全绿且 fresh A 级 implementation review Blocker/P1=`0/0` 后才 `done/accepted`。

## 10. 验收结果

2026-08-29 已 `ready/done/accepted`。operation-scoped bundle-first `resolve` 与 `replayByKey` 消费 06-018 三键 seam。focused 4 files / 238 tests；item-03 1043 tests；tsc/architecture/write-owner/API/diff 全绿。fresh A 级 implementation review=`ACCEPT 0/0/2`。public/composition 不变。

revision 2 现为`ready / done`。06-018 implementation已`done/accepted`（`06fd91d6`）；actual-export preflight确认三键 `readBundleByCommandKey` 与 named types 足够本 allowlist 消费，无需 Admin Contract 纠偏。fresh scoped A级Contract review=`ACCEPT 0/0/3`。implementation review=`ACCEPT 0/0/2`。04-034 已accepted但不是038直接前置。DoD不再声称Credential携带capabilities，也不得把historical absent规则套到ordinary concurrency。
