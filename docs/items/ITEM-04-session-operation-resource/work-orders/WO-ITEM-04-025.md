# WO-ITEM-04-025 Production ResultResource binding and Application composition

> 本 WO 是 R-D ModelCall 主链最近的foreign前置。它纠正Attempt binding缺失Operation relation的问题，从canonical durable Session/Operation truth产生Resource fences，并把accepted 04-024 Store与同一Host Clock组合为唯一source-internal ResultResource Application producer。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-025` / `CTR-ITEM-04-121` |
| 设计修订 | `7` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review最终 `Blocker/P1/P2 = 0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 ModelCall production composition foreign exit` |
| 直接前置 | `WO-ITEM-04-019/021/022/023/024`均`done/accepted`；`WO-ITEM-03-028`已accepted，029仅作future consumer |
| 迁移分类 | `部分直接迁移 + Contract纠偏 + 全新组装`；Adeptify仅参考单composition root，vendor copy=`0` |
| 风险等级 | `A`：internal Port/input、durable Session/Attempt relation、production composition、restart/response-loss |
| 完成等级 | ResultResource production Application producer达到`composed / 功能可用`；不提升public/Runtime/consumer_proven |

## 1. 功能与目标

完成后，ModelCall后继可从一个source-internal factory取得真实ResultResource Application：Session fence来自当前durable Session revision，Attempt fence来自明确Operation内的retained dispatch fact，正文最终写入04-024 encrypted Store。Host重启或publish receipt丢失后，同一命令仍以durable relation和Store inspection恢复，不扫描猜测Attempt。

保留：ResultResource manifest/Store/native十command、Session/Operation状态机、错误与public surface。改变：create/regenerate的Attempt producer输入必须同时携带exact Operation ref；Attempt binding按显式relation查找。忽略：testing首个命中逻辑、Memory安全能力、04-011 native大闭包。非目标：ITEM-03 artifact/Usage/network preparation、public export、Runtime激活、retention/purge/GC、第二Attempt索引。

## 2. 必要背景与系统边界

Operation aggregate只保证自身`attempts[]`内ID唯一。现有Port输入`attemptRef + sessionRef`无法确定该Attempt属于哪个Operation；testing遍历owner全部Operation并返回首个命中，还没有核对请求revision。把它搬到production会在两个Operation复用同一Attempt ID时绑定错误owner/fence。

最小修复不建owner-wide index：调用方本来就持有Operation ref，故`ResultResourceCreateInput`增加paired optional `producedByOperationRef`，与`producedByAttemptRef`同时有或同时无；regenerate的`Omit`同时排除两个producer refs，并增加required `regenerationOperationRef`；`bindDispatchedAttempt`增加required `operationRef`。Adapter以Operation ID direct get，再验证retained fact的exact Operation/Attempt revision。canonical producer identity固定为`{attemptRef,attemptFenceDigest}`，Operation ref只用于无歧义lookup；manifest v1不新增Operation字段，既有wire/digest逐字节不变。

设计修订3对实现期exact blocker的唯一裁决为 **A**：升级accepted Domain `proposeResultResourceRegeneration`的canonical rejection invariant，从“Attempt exact ref相同即拒绝”改为“Attempt exact ref与attempt fence digest两项都相同才拒绝”。不选B：Application不得删除或绕过Domain proposal guard，否则会出现第二套可接受性规则。不选C：回退Contract会再次把跨Operation可重复Attempt ID误当为全owner唯一，并与manifest v1已持久化的fence身份矛盾。

设计修订4对Memory retention projection exact blocker的裁决为 **只更新TestKit parity expected**：`createMemorySessionOperationPorts`已直接复用production `createResultResourceProductionBindings`，因此Memory新建Resource必须消费CTR-121的Session NUL fence，不得保留旧colon preimage或为旧hex建立testing分支。旧`MEMORY_MANIFEST_DIGEST` / `MEMORY_UNTIL_USE_GUARD_DIGEST`只存在`result-resource-retention-projection.test.ts`，不是Item Contract、accepted fixture或通用guard golden truth。manifest v1的schema、canonical encoding、digest domain/algorithm与decoder均不变；只是新建manifest的`sessionFenceDigest`输入改为canonical值，所以其派生manifest/use-guard digest必须变化。已持久production manifest不重写，Memory也不声称process-restart migration。

设计修订5对risk-A Session producer authenticity P1的裁决为 **由Session repository owner开放唯一internal canonical seam**。设计修订7以`canonicalizeSessionStoredRecordV1`替代rev5曾命名的bytes-only encoder，以下rev7定义为最终truth。

设计修订6只同步当时的internal export acceptance；设计修订7把该exact export name一并替换为最终canonical seam，不扩大其他Session验收。

设计修订7对final risk-A P1的裁决为 **Session owner一次canonicalize，consumer只读owner返回的安全副本**：`atomic-session-repository.ts`新增且只保留`canonicalizeSessionStoredRecordV1(input: unknown): Readonly<{ readonly record: Readonly<SessionStoredRecord>; readonly bytes: Uint8Array }>`。该函数必须用repository唯一private `SESSION_CORE_CODEC_V1`对输入完成closed validation/canonical encode，再从这些exact bytes经同一codec decode出递归安全、无caller alias的canonical record，返回frozen外层对象与fresh bytes；`record`和`bytes`必须表示同一canonical value。它**替代并移除**`encodeSessionStoredRecordV1`，不得两者共存。repository继续直接使用同一private codec；ResultResource binding只direct import这一seam，不得读取raw record两次或维护第二份Session stored-record grammar。该seam仍仅为source-internal adapter seam，不进`session/core/index.ts`、package/public export、API report或Runtime surface。

## 3. 架构位置与调用链

```text
future ModelCall adapter
→ composeTauriItem04ResultResourceApplication({host,runtimeIdentity})
→ Atomic Session/Operation repositories
→ createResultResourceProductionBindings({runtimeIdentity,sessionRepository,operationRepository})
→ createResultResourceApplicationService
→ composeTauriItem04ResultResourceStore(host) + host.clock
→ 04-024 Tauri/SQLite/Keychain Store
```

## 4. 技术逻辑

Session binding一次`getSession(id)`，exact ref/state/owner/value digest通过后按CTR-121的NUL预像计算fence。其精确验证顺序为：先closed-read envelope且只捕获`ref/valueDigest/record`三个字段；把该次捕获的raw `record`传给Session owner的`canonicalizeSessionStoredRecordV1(record)`；立即要求`sha256Digest(result.bytes) === envelope.valueDigest`；此后只从`result.record`投影`core.ref/state/owner/ownerNamespaceDigest`并核对envelope ref exact等于core ref、owner tuple内部一致以及RuntimeIdentity。binding不得再访问raw record，也不得closed-read/复验`schemaVersion/persistence/timestamps/acceptedClock`等owner grammar。canonicalize失败、digest不等、envelope↔canonical record relation不等或owner tuple内部矛盾都是`RECONCILIATION_REQUIRED`；正常canonical record的`core.owner.appId/ownerSubjectId/ownerNamespaceDigest`若与captured RuntimeIdentity不同，才按foreign映射`RESOURCE_NOT_FOUND`。stale ref或purging/purged仍是`RESOURCE_NOT_FOUND`。所有失败都在Resource Store/Clock/body前结束。

Attempt binding一次`operationRepository.get(operationRef.id)`且`list=0`：aggregate Session必须exact；请求`operationRef`必须等于目标transition fact的`committedOperationRef`，不等于也不替换为current aggregate latest ref，current revision允许因后续settle/restart更高。查找exact `{committedOperationRef,changedAttemptRef}` fact；`mark-dispatched`直接使用其command fingerprint，`mark-receiving`只证明请求relation并必须唯一回溯同Attempt的更早dispatch fact，fence仍取后者。prepared/terminal fact本身、wrong ref/revision/Session、零个或多个dispatch relation、malformed envelope全部拒绝且Resource Store/Clock/body iterator为0。

Application closed input correction exact为：create optional集合增加`producedByOperationRef`，并要求它与`producedByAttemptRef`做presence等价；regenerate required集合增加`regenerationOperationRef`，与既有`regenerationAttemptRef`共同传入binding；Port调用固定为`{operationRef,attemptRef,sessionRef,purpose,sourceRef?}`。任一extra、单边present、kind/id/revision非法均在任何Port前`RESOURCE_INVALID`；binding返回的Operation ref还必须exact等于请求，不能只比较ID。

regenerate在任何Resource Store/Clock/body调用前先绑定`regenerationOperationRef + regenerationAttemptRef`得到next fence，binding成功后才读取source manifest。单一canonical invariant由Domain `proposeResultResourceRegeneration`拥有；其现有输入shape不变，仍为`{source,expectedRevision,regenerationAttemptRef,attemptFenceDigest,additionalLineage,createdAtMs}`。函数先按既有closed decode验证source manifest、expected revision、next Attempt ref、next fence与`createdAtMs`，再执行以下identity算法，最后沿用原有additional-lineage验证与proposal：

1. `sourceProducer`只取`source.producedByAttemptRef + source.attemptFenceDigest`；manifest validator已保证两者同时present或同时absent。
2. `nextProducer`只取validated `regenerationAttemptRef + attemptFenceDigest`。
3. 仅在source producer present，且`kind/id/revision`逐项等于next Attempt ref，且digest字符串exact相等时拒绝。Domain pure seam沿用现有`invalid()`，抛`TypeError("RESOURCE_INVALID")`；不新增Domain/public error discriminant。
4. source producer absent，或Attempt ref/digest任一单项不同，都继续原有lineage/ref/digest proposal。Operation ref不是该函数输入，不加入identity或manifest。

Application在source manifest读取后、其他Store/Clock/body效果前保留对这一Domain invariant的exact pre-effect projection：同一producer映射稳定`RESOURCE_REGENERATION_ATTEMPT_INVALID`与既有safe context；它不得仍只按Attempt ref拒绝，也不得把其他Domain `RESOURCE_INVALID`统一误映射为regeneration-attempt错误。这个Application分支只是稳定错误和effect ordering投影，不是可以替代Domain proposal的shim。

历史dispatch fact不会因receiving/settle删除。因此已publish但receipt丢失后，即使Operation随后terminal，same input仍可取同fence并由04-024 `inspectWrite`返回durable结果；different key/fingerprint仍冲突，不能借历史fact创建第二truth。Composition只从`session/core/index.ts`和adapter exported internal seams消费；core不反向依赖composition/adapter/Host。

## 5. Contract

### CTR-ITEM-04-121

本WO逐字执行`CTR-ITEM-04-121`：paired Operation/Attempt input、Session fence NUL预像、retained dispatch fact lookup、source-internal composition factory与internal revision `2`均以Item Contract为唯一事实源；manifest/Store/native版本继续为`1`。实现不得用测试约定改变或补充该Contract。

- **Surface：** source-internal ResultResource create/regenerate inputs与Attempt binding增加exact Operation relation；新增production binding adapter和Tauri Application composition factory；无public/Runtime/Host field。
- **输入 / 输出：** paired Operation/Attempt refs、exact Session ref、canonical repository envelopes → frozen Session/Attempt bindings；composition closed `{host,runtimeIdentity}` → `ResultResourceApi & ResultResourceUseBindingPort`。
- **稳定错误：** Session missing/foreign/stale→`RESOURCE_NOT_FOUND`；Operation↔Attempt relation missing/foreign/stale→`RESOURCE_REGENERATION_ATTEMPT_INVALID`；Host `RUNTIME_NOT_READY|HOST_CAPABILITY_MISSING|STORAGE_UNAVAILABLE`→`RESOURCE_UNAVAILABLE`；corrupt/malformed envelope或fact、`STORAGE_CORRUPT|HOST_RESPONSE_INVALID`及malformed adapter output→`RECONCILIATION_REQUIRED`。这些binding/composition失败均在Store、Clock与body iterator前fail closed，三者调用数0。same producer identity在next binding成功并读取source manifest后映`RESOURCE_REGENERATION_ATTEMPT_INVALID`；该row固定`store.getPublished(sourceRef)=1`、其他ResultResource Store methods=0、Clock=0、body=0。错误均不得泄漏owner/digest/payload。
- **Mock / 消费方：** Memory/TestKit只同步semantic parity，不是production证据；首个计划production consumer是future `WO-ITEM-03-029`。
- **版本：** ResultResource internal input/Port revision `2`；manifest/Store/native command/public/API/runtime版本不变。

精确文件范围如下。

实现与新验收：

```text
packages/sdk/src/session/core/domain/result-resource.ts
packages/sdk/src/session/core/ports/result-resource-prerequisites.ts
packages/sdk/src/session/core/application/result-resource-service.ts
packages/sdk/src/session/adapters/atomic-session-repository.ts
packages/sdk/src/session/adapters/result-resource-bindings.ts
packages/sdk/src/composition/item04-result-resource-application.ts
packages/sdk/test/fixtures/item-04/result-resource-production-composition-v1.json
packages/sdk/test/item-04/result-resource-production-composition.test.ts
```

Contract升级所需的现有consumer/fixture同步，仅允许：

```text
packages/sdk/src/testing/item-04-memory/session-operation.ts
packages/sdk/test/item-04/result-resource.test.ts
packages/sdk/test/item-04/result-resource-retention-projection.test.ts
packages/sdk/test/item-04/memory-parity.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts
packages/sdk/test/item-04/session-service.test.ts
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/plan.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-025.md
```

Rev7不新增任何allowlist路径。其既有路径内的增量严格限于：`atomic-session-repository.ts`以canonicalizer替换旧encoder export；`result-resource-bindings.ts`消费canonicalizer并删除Session raw-record第二decoder；`session-core-boundary.test.ts`同步exact internal export/import truth并加入第二decoder mutant；`session-service.test.ts`只替换CASE-002上述一个export literal；`FX-ITEM-04-124` fixture与production composition test只补different-command conflict row/assertion。不得借rev7修改repository读写行为、Session codec bytes/schema、其他fixture/golden或其他测试断言。

## 6. 行为与边界

Testing file只同步paired Operation relation与production/TestKit semantic parity；不得被composition import或作为production/restart/security证据。accepted `result-resource-v1.bundle.json`保持逐字节不变，旧regression harness只在构造v2 Application input时补入其已冻结的canonical Operation relation；manifest v1仍只有`producedByAttemptRef + attemptFenceDigest`，不得加入Operation字段。新输入、producer identity与错误分类的正负面literal truth全部归`FX-ITEM-04-124`。禁止修改Host/native/04-024 Store、Model、package/public entrypoint、API baseline、roadmap/GOAL/其他Item。若必须改manifest、Store Port、Operation facts、public/API/runtime或新增index/table，停止并回设计。

`result-resource-retention-projection.test.ts`的expanded allowlist只允许更新两个受Session fence影响的literal：`MEMORY_MANIFEST_DIGEST="sha256:2e79d4f2beca8da785fd7765e803f48c0b5047821f2c73ec8741e40df3cb5e23"`与`MEMORY_UNTIL_USE_GUARD_DIGEST="sha256:cefd615f1e14bc87199647e5f6306913f8c24fe5bca06a5619dcbf04579193ff"`。前者必须由新建resource的完整manifest v1 preimage（其中Session fence按CTR-121 NUL预像）独立复算；后者必须保留现有`independentGuardDigest`，以accepted canonical encoder从新manifest literal、current `until`、owner/session/ref重算并与Memory输出相等。use-guard preimage/version/limits与batch算法不变；由于该test没有绑定batch-guard literal，不得顺带修改CTR-005通用guard/batch golden hex、其他fixture或assertion。

Session authenticity同刀必须在`FX-ITEM-04-124` / production composition test执行semantic tamper，不用source/AST自证：正常repository envelope的`valueDigest` exact等于`sha256(canonicalizeSessionStoredRecordV1(record).bytes)`，且返回record与bytes无raw caller alias；valid record + arbitrary/mismatched envelope digest、以及`core.owner` / `ownerNamespaceDigest`内部不一致均映射`RECONCILIATION_REQUIRED`；两类都必须经production binding再进Application，断言Session repository direct get=1、ResultResource Store/Clock/body=0。现有`SESSION-FOREIGN`必须改为owner tuple内部一致、重算canonical valueDigest的真实foreign envelope，其expected仍为`RESOURCE_NOT_FOUND`，不得用篡改一个owner字段冒充foreign。`securityRows.OWNER-DRIFT`必须在同一组合测试中真正执行：使用另一个自洽valid RuntimeIdentity读取原owner的canonical Session envelope，稳定`RESOURCE_NOT_FOUND`且Store/Clock/body=0。fixture load/row-count不等于执行证据。

`session-core-boundary.test.ts`必须冻结`atomic-session-repository.ts`的source exports恰好为`canonicalizeSessionStoredRecordV1 + createAtomicSessionRepository`，并断言canonicalizer不从core/package index导出、旧`encodeSessionStoredRecordV1`不存在。`result-resource-bindings.ts`必须direct import该seam，且不得出现第二Session codec/canonical JSON/`JSON.parse`或手写full stored-record decoder。边界测试还必须执行一个in-memory source mutant：在`validateSessionEnvelope`中向canonicalize之后重新加入对raw record的`readExact(...["schemaVersion","core","acceptedClock"])`及`persistence/createdAtMs/updatedAtMs`读取，现有boundary predicate必须拒绝该mutant；仅检查import名或禁用`JSON.parse`不算通过。

`session-service.test.ts` expanded allowlist只允许修改CASE-002的`exportedDeclarations(repositoryFile)` expected array，使其exact等于`["function:canonicalizeSessionStoredRecordV1", "function:createAtomicSessionRepository"]`。其他test code、case、fixture/golden与expected必须零diff；该test通过只证明source export inventory同步，不替代Session authenticity semantic tamper与production composition验收。

`BEH-ITEM-04-042`要求所有binding/composition失败先于Store/Clock/body；production binding只能direct get，owner-wide list恒为0；terminal/restart后同一Resource命令仍按historical dispatch fact恢复，但different命令仍受04-024 conflict/fingerprint约束。错误矩阵必须区分not-found、invalid-attempt、unavailable与reconciliation，不能把Host unavailable伪装成relation miss或把corruption伪装成retryable unavailable。Memory只能证明semantic parity，不能证明Host、durability或security。

Response-loss验收不得只覆盖same-command replay。`FX-ITEM-04-124.recoveryRows`新增且只新增`SAME-KEY-DIFFERENT-COMMAND`：在现有遍历的每个`begin`与`publish` loss point中，完成same-command recovered/restart断言后，再以相同`resourceId/session/producer/idempotencyKey/body`、仅把command fingerprint绑定字段`mediaType`改为另一个合法值调用`create`。必须exact失败为`IDEMPOTENCY_CONFLICT`；相对该次调用前`inspectWrite=+1`、`beginStage=+0`、`publish=+0`、body iterator acquisition=`+0`。不得通过换key、非法输入或提前消费body制造冲突，也不得修改04-024 Store/fingerprint行为。

## 7. 验收

`FX-ITEM-04-124`至少覆盖：active/archived与stale/purging Session；两个Operation使用相同Attempt ID仍由显式Operation精确选择；wrong Operation/revision/Session；dispatch与receiving；settled后的same-command replay；repository/Host重建；begin/publish response loss；same key + different command conflict；foreign/malformed envelope；extra/accessor/Proxy；Host未ready/owner drift。producer identity必须有一正一反literal：source与next的Attempt exact ref、dispatch fence都same时失败为`RESOURCE_REGENERATION_ATTEMPT_INVALID`，精确调用数为`store.getPublished(sourceRef)=1`、其他ResultResource Store methods=0、Clock=0、body=0；跨Operation的Attempt exact ref相同但dispatch fence不同必须成功并产生新revision，manifest仍无Operation字段。`result-resource.test.ts`还必须直接覆盖Domain proposal的三个literal：`same exact Attempt + same fence`抛`TypeError("RESOURCE_INVALID")`；`same exact Attempt + different fence`成功产生revision+1 proposal；`different Attempt + same fence`也成功，且两个成功row的lineage/ref/digest算法不变。错误分类fixture/assertion必须逐类覆盖：Session missing/foreign/stale=`RESOURCE_NOT_FOUND`；Attempt relation missing/foreign/stale=`RESOURCE_REGENERATION_ATTEMPT_INVALID`；Host `RUNTIME_NOT_READY|HOST_CAPABILITY_MISSING|STORAGE_UNAVAILABLE`=`RESOURCE_UNAVAILABLE`；corrupt envelope/fact、`STORAGE_CORRUPT|HOST_RESPONSE_INVALID`=`RECONCILIATION_REQUIRED`。错误分类的每个失败row都断言Store/Clock/body iterator=0；其余断言direct get次数、owner-wide list=0、fence literal、manifest/snapshot/ref与safe error。Production composition测试必须经过04-024 Store factory seam；Memory仅跑parity，不可替代它。

| `FX-ITEM-04-124` classification rows | expected safe code | ResultResource Store / Clock / body |
|---|---|---|
| Session missing / foreign / stale | `RESOURCE_NOT_FOUND` | `0 / 0 / 0` |
| Operation↔Attempt relation missing / foreign / stale | `RESOURCE_REGENERATION_ATTEMPT_INVALID` | `0 / 0 / 0` |
| `RUNTIME_NOT_READY` / `HOST_CAPABILITY_MISSING` / `STORAGE_UNAVAILABLE` | `RESOURCE_UNAVAILABLE` | `0 / 0 / 0` |
| corrupt envelope / fact、`STORAGE_CORRUPT` / `HOST_RESPONSE_INVALID` | `RECONCILIATION_REQUIRED` | `0 / 0 / 0` |
| source / next same producer identity | `RESOURCE_REGENERATION_ATTEMPT_INVALID` | `getPublished(sourceRef)=1；其他methods=0 / 0 / 0` |

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/result-resource-production-composition.test.ts \
  packages/sdk/test/item-04/result-resource.test.ts \
  packages/sdk/test/item-04/result-resource-retention-projection.test.ts \
  packages/sdk/test/item-04/item04-result-resource-store.test.ts \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  packages/sdk/test/item-04/session-service.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false
```

Strict gate以NodeNext/ES2024及`--strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --skipLibCheck false`覆盖本WO全部source/test roots并exit 0。随后运行：

```bash
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Definition of Done：paired relation在所有create/regenerate路径closed decode；Session fence literal与Attempt dispatch fact relation逐字节通过；Session canonical record安全副本、bytes/valueDigest/envelope ref/owner tuple只由owner canonicalizer复验，binding不二次读取raw record，tamper=`RECONCILIATION_REQUIRED`、genuine foreign=`RESOURCE_NOT_FOUND`且Store/Clock/body=0，`OWNER-DRIFT`与第二decoder boundary mutant已真实执行；current aggregate revision高于请求fact revision仍能精确恢复且绝不替换caller ref；Domain proposal与Application pre-effect投影共用同一producer identity语义，同Attempt+同fence稳定拒绝（Domain=`RESOURCE_INVALID`，Application=`RESOURCE_REGENERATION_ATTEMPT_INVALID`）、同Attempt+不同fence稳定成功；duplicate IDs、Session/Attempt missing/foreign/stale、Host unavailable与corruption分别按冻结错误矩阵且Store/Clock/body=0；dispatch/receiving、terminal后same-command、restart、publish response-loss恢复通过，same key + changed mediaType稳定`IDEMPOTENCY_CONFLICT`且body/begin/publish delta=`0/0/0`；composition只用同一Host的Atomic/Lease/Clock/04-024 Store；owner-wide list/index/ledger/cache、Memory production、foreign Application deep import为0；accepted v1 fixture、manifest v1与public/API/runtime truth不变；fresh A级review Blocker/P1=`0/0`。

## 8. 失败与恢复

Session/Operation relation失败零Resource effect。begin/append/finalize/publish失败沿04-024 durable inspection恢复；transport异常不是commit verdict，不自动重放。Composition factory输入、Host source或identity不合法时fail closed，不fallback到Memory/Atomic Resource Store。若发现retained facts不能唯一证明dispatch relation、response-loss需要current mutable Attempt、或ModelCall必须靠closure/scan猜Operation，立即停止并提交Contract blocker，不用第二索引、shim或cast补洞。

## 9. 开工顺序

实现者先冻结paired input与fact lookup tests，再写binding adapter，最后接composition；每完成一层跑focused gate。交付报告必须列出exact diff、direct get/list/Store/Clock counts、restart/response-loss结果、API unchanged证据和未运行项。accepted后只关闭ITEM-03的ResultResource foreign blocker；029其余三个owner exit仍保持blocked，由协调者串行更新其他Item/roadmap并创建精确local checkpoint。
