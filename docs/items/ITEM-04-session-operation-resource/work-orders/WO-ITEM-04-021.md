# WO-ITEM-04-021 ResultResource current-retention projection correction

> 本 WO 是 ResultResource module-local core 重组的紧邻前置。当前 Contract 已冻结 content manifest 与 mutable retention control 分离，但 accepted implementation 在 snapshot、expiry、list filter与bind guard的部分路径仍读取 publish-time `manifest.retention`。本刀先用一份窄、可归因的 A 级行为纠偏闭合所有current-retention观察路径，再允许下一刀做纯 topology 重组。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-021` / `CTR-ITEM-04-117` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh A级implementation review最终Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline correctness blocker` |
| 直接前置 | `WO-ITEM-04-007`、`WO-ITEM-04-007-B/C/D/E/F/G/H/I/J/K`、`WO-ITEM-04-008`、`WO-ITEM-04-010` 均 `done/accepted` |
| 后继 | ResultResource semantic core / operation-resource-use adapter inversion |
| 迁移分类 | `最小设计纠偏 + 现有实现修复`；vendor copy=`0` |
| 风险等级 | `A`：改变 retention mutation 后的可见性、expiry 与 use-guard 输入，但不改变 schema/wire/public surface |
| 完成等级 | ResultResource current-retention cross-Application behavior达到`功能可用`；不提升native/composed/public maturity |

## 1. 功能与目标

`CTR-ITEM-04-005/006` 已要求：manifest 的 retention 只是 publish-time initial，current truth 位于 `ResultResourceRetentionControlV1`；snapshot 的 `retention/retentionRevision`、list filter、expiry 与 bind use-guard 都必须消费 current available control。

当前实现存在四处漂移：

1. `projectResultResourceSnapshot` 接受 `retentionRevision`，但仍把 `manifest.retention` 投影为 snapshot retention；
2. `get/read/bindForUse` 的 expiry 使用 `manifest.retention`；
3. `bindForUse` 的 use-guard preimage 使用 `manifest.retention`；
4. Memory Store 的 `listPublished.retentionKinds` 使用 `manifest.retention.kind`。

因此一次成功的 `setRetention(session → pinned/until)` 不会完整影响后续 `get/list/read/bindForUse`，create/regenerate/prepared/prompt的published replay snapshot也可能投影错误。现有 fixture 只覆盖 initial revision，未闭合跨 Application 组合行为。

## 2. 必要背景与系统边界

本刀连接已 accepted 的 ACT-007 ResultResource lifecycle、ACT-008 retention/GC 与 ACT-010 Memory composition。它只修正同一 owner 模块内两个既有 Application 对同一 retention control 的观察关系，不新增 native Store、public facade 或产品能力，也不替代后续 ResultResource module-local core 重组。

## 3. 架构位置与调用链

```text
ResultResourceRetentionApplication.setRetention
→ shared authoritative retention control CAS
→ ResultResourceApplication.{get,list,read,bindForUse}
→ ResultResourceStorePort.{getPublished,getControl,listPublished}
→ current available control validation
→ snapshot / expiry / retention filter / use-guard
```

Manifest 继续拥有 immutable content generation、digest、lineage 与 publish-time initial retention；Control 继续是 current retention、retention revision 与 purge state 的唯一 owner。Application 不创建第二 control store，也不从 manifest 猜 current retention。

## 4. 技术逻辑

### 4.1 Current control 投影

- `projectResultResourceSnapshot` 必须由调用方同时提供已验证的 current retention 与 current retention revision；snapshot 使用二者，不再从 manifest 复制 retention。
- Application 读取 manifest 后必须读取、closed-validate 并绑定 same ref、same Session、same manifest digest 的 control。
- `state="available"` 才可形成可读/可绑定 snapshot。对`get/read/bindForUse/published replay`，`purged`映射`RESOURCE_NOT_FOUND`、`purging`映射`RESOURCE_UNAVAILABLE`、expired映射`RESOURCE_EXPIRED`；control absent/malformed/relation drift映射`RECONCILIATION_REQUIRED`。`getControl`抛出的accepted definite-unavailable Store error映射`RESOURCE_UNAVAILABLE`，其他throw映射`RECONCILIATION_REQUIRED`。
- `get/read/list/bindForUse` 的 expiry 一律按 current available retention 判断；list单独遵循§4.3：late purged/purging/expired/filter mismatch都隐藏，不返回前三种状态错误。
- create/regenerate的same-command published replay、publish response-loss recovery、prepared-input/prompt-intent的published replay也必须通过同一current-control helper投影；available返回current snapshot，purging/purged/corrupt按上述映射，不再产生publish-time retention snapshot。

### 4.2 Exact 控制顺序与错误优先级

| 方法 | 固定顺序 | 第一处失败后的调用 |
|---|---|---|
| `get` | closed ref → Clock一次 → `getPublished`/manifest验证 → Session read bind → `getControl`/relation/state → expiry → snapshot | Clock unsafe时Store 0；manifest absent/malformed时Session/control 0；Session失败时control 0 |
| lazy `read` first `next()` | sync input/range copy → Clock一次 → `getPublished`/manifest验证 → Session read bind → `getControl`/relation/state → expiry → range → `openVerifiedRead` | 与get相同；control/state/expiry/range失败时body/open 0 |
| `list` | closed input → Session list bind → Clock一次 → `listPublished` → page/manifest/owner/order验证 → 按返回顺序逐项`getControl`/relation/state/filter/expiry/project | 第一项corrupt/unavailable即停，后续control 0；hidden item可继续下一项 |
| `bindForUse` | closed input → Session read bind → Clock一次 → 按first-occurrence ref逐项`getPublished` → foreign masking → manifest/ref验证 → `getControl`/relation/state → expiry → use-guard；全部成功后batch guard | 第一处失败即停，后续ref的published/control为0；partial bindings不返回 |
| create/regenerate/prepared/prompt published replay | 完成各自accepted input/binding/lineage/Attempt/fingerprint前置 → `inspectWrite`；若`published`则Clock一次 → retained manifest验证 → `getControl`/relation/state → expiry → replay snapshot/receipt | retained command已证明published时successor lookup与write均为0；非published regenerate才读取successor并维持revision conflict |

错误优先级由上述调用顺序决定。manifest absent/foreign在control之前处理；Clock保持当前优先级；control state在expiry之前处理，因此purged/purging不会泄漏旧expiry。Store抛出的对象即便是captured `ResultResourceError`也不是Application truth；除accepted definite-unavailable shape外一律重新映射`RECONCILIATION_REQUIRED`。safe error context按调用点冻结：get/read只含caller输入的`resourceRef`；list只含caller输入的`sessionRef`；bind含caller输入的`sessionRef/resourceRef`；create/regenerate/prepared/prompt replay只含validated caller input或expected target可知的ref。不得从manifest补充caller未知Session，不得包含retention、digest、media type、owner、path、stage或raw cause。

### 4.3 List 线性化与 use-guard

- `ResultResourceStorePort.listPublished` 的 `retentionKinds` 与 `snapshotWallTimeMs` 语义明确为按同一 authoritative current control 过滤；Store 仍只返回 manifests，Application 对每一项重新读取并验证 control 后投影，不能信任 Store 过滤代替边界校验。
- Memory Store 必须以 shared `maps.controls` 的 current available control 过滤；absent、purging、purged、relation drift 不得作为 published list item 返回。Application late observation是每个item的最终可见性点：late `purging/purged`、retentionKinds不再匹配或已到期则隐藏该item；missing/malformed/relation drift仍为`RECONCILIATION_REQUIRED`，definite unavailable为`RESOURCE_UNAVAILABLE`。
- mutation发生在Store观察前时按新control过滤；发生在Store观察后、Application逐项观察前时按late control隐藏或投影；发生在Application观察后时本次item按已观察revision返回。under-filled page合法并原样携带Store `nextCursor`，不会为补满page追加无界读取。相同cursor下未来重新list可观察新revision；不声称跨mutation snapshot isolation。
- `bindForUse` 的 use-guard preimage使用 current available retention；manifest digest、content metadata、owner/session/ref/purpose/batch算法与 literal bytes不变。
- `openVerifiedRead`、正文、路径与 durable in-use 写入仍为 0。

### 4.4 Exact allowlist

Production：

```text
packages/sdk/src/session/domain/result-resource.ts
packages/sdk/src/session/application/resource-service.ts
packages/sdk/src/testing/item-04-memory/resource.ts
```

Tests：

```text
packages/sdk/test/item-04/result-resource-retention-projection.test.ts  # 新建
packages/sdk/test/item-04/result-resource.test.ts                       # 只在签名回归确需时修改
packages/sdk/test/item-04/result-resource-use-binding.test.ts           # 只在签名回归确需时修改
packages/sdk/test/item-04/resource-gc-purge.test.ts                      # 只在组合回归确需时修改
packages/sdk/test/item-04/memory-parity.test.ts                          # 只在组合回归确需时修改
packages/sdk/test/item-04/prepared-input-write.test.ts                   # published replay回归
packages/sdk/test/item-04/prepared-input-recover.test.ts                 # published replay回归
packages/sdk/test/item-04/prompt-intent-resource.test.ts                 # published replay回归
```

主 Session可修改本 WO、ITEM-04 README/plan/contract/behavior与accepted后的roadmap。Fixture JSON、Port方法/字段、public/API、package entrypoint、Host/Storage/Rust及其他 Item 均禁止修改。

## 5. Contract

### CTR-ITEM-04-117

- **Surface：** existing create/get/list/read/regenerate/bindForUse、setRetention与Store/Retention Store surface逐字段不变；snapshot 的 retention 与 revision来自 current available control。
- **输入 / 输出：** existing inputs不变；全部published snapshot、get/list/read/bind expiry、list retention filter与bind use-guard统一消费current available control；list允许mutation race导致under-filled page并保留Store cursor。
- **稳定错误：** §4.2顺序；对get/read/bindForUse/published replay，purged=`RESOURCE_NOT_FOUND`、purging=`RESOURCE_UNAVAILABLE`、expired=`RESOURCE_EXPIRED`；list late purged/purging/expired/filter mismatch隐藏。所有方法的definite Store unavailable=`RESOURCE_UNAVAILABLE`，control missing/malformed/ref-session-manifest relation drift/unknown throw=`RECONCILIATION_REQUIRED`。既有 input、foreign/absent/integrity/Clock优先级不变。
- **Mock / 消费方：** ACT-010 Memory production composition、ResultResource/Retention Application、Model/Function/Agent/Artifact downstream；Mock只证明semantic state/reopen，不声称native durability。
- **Owner：** immutable manifest、mutable control、Store filter、Application projection各一个owner；不新增 ledger、cache、fallback或第二写者。
- **版本：** schema、manifest/control canonical bytes、content/use/batch digest domain separators、Port/public/API/runtime capability版本均不变；本次只纠正已冻结 current-control语义。

## 6. 行为与边界

### BEH-ITEM-04-038

在同一个 Memory production composition 中，先 create `retention=session`，再成功 setRetention 到 `pinned` 或 `until`：后续 get/list/read/bindForUse与published replay必须一致观察 current retention revision；list filter按current kind，expiry按current `until`，bind use-guard按current retention preimage。manifest bytes/digest/ref/content metadata始终不变。setRetention/list与purge/list race按§4.3线性化；list late purging/purged/expired/filter mismatch隐藏，其他方法按§4.1分码；missing/corrupt/drift control fail closed。所有失败路径不读正文、不写 in-use、不改 manifest/control。

## 7. 验收

新增测试分成两层，不互相冒充：

Memory production composition黑盒只覆盖其公开API可观察的行为：

1. `create(session) → setRetention(pinned) → get` 返回 `pinned/revision 2`；
2. 同一资源在 list 的 `retentionKinds=session` 中消失、在 `pinned` 中出现；
3. 改为未来 `until` 后 read/bind成功且 use-guard与current retention相符；到期后 read/bind返回 `RESOURCE_EXPIRED`，list不可见；expected use-guard hex必须由accepted Kernel encoder+hash独立oracle计算，禁止import candidate digest helper自证；
4. same-command create/regenerate published replay观察current retention；
5. crash/reopen同一 Memory shared state后观察结果不变。

Source-local controllable/corruptible `ResultResourceStorePort` harness至少覆盖control absent/malformed/ref/session/manifestDigest drift、purging、purged、definite unavailable与unknown throw，并逐方法断言§4.2 exact call order、停止位置、safe error keys、body read与durable reference write为0。Manifest initial retention/digest不变、setRetention/list与purge/list的Store-before/late-control-before/Application-after三窗口、hidden item/under-filled page/`nextCursor`、prepared/prompt published replay均在该harness或已有focused tests证明。Memory controller没有corruption/pause/manifest/prepared/prompt seam，不得为本WO新增这些seam，也不得把source-local证据称为production-composition black box。

对抗矩阵必须覆盖get/read/list/bind/replay的definite unavailable、unknown throw与captured `ResultResourceError`，并证明safe keys、Clock次数、第一失败后的后续ref/control/body/successor调用为0。Guard expected固定使用独立literal canonical limits、manifest digest与最终hex；不得从candidate binding、candidate digest helper或candidate limits常量回填expected。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/result-resource-retention-projection.test.ts \
  packages/sdk/test/item-04/result-resource.test.ts \
  packages/sdk/test/item-04/result-resource-use-binding.test.ts \
  packages/sdk/test/item-04/resource-gc-purge.test.ts \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-04/prepared-input-write.test.ts \
  packages/sdk/test/item-04/prepared-input-recover.test.ts \
  packages/sdk/test/item-04/prompt-intent-resource.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/session/domain/result-resource.ts \
  packages/sdk/src/session/application/resource-service.ts \
  packages/sdk/src/testing/item-04-memory/resource.ts \
  packages/sdk/test/item-04/result-resource-retention-projection.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Strict root只允许当前已登记的foreign debt；三份changed production source与新测试新增diagnostic必须为0。Fresh A级scoped review Blocker/P1=`0/0`。本刀不要求新的RC build：package/public export、declaration与composition入口均未变化；以现有Memory production composition的跨Application smoke代替，下一份ResultResource core WO再运行clean-installed package smoke。

Definition of Done：上述focused与ITEM-04 full通过；current retention跨全部snapshot/get/list/read/bind/replay一致；两个list race与exact call order通过；manifest/control/digest/fixture/public/API无漂移；failure paths外部副作用为0；architecture/API/docs/diff通过；fresh review Blocker/P1清零。

## 8. 失败与恢复

若修复需要改变manifest/control schema、Port方法或字段、canonical JSON、digest/preimage/literal hex、ref revision、list cursor/pagination、错误闭集、public/API/runtime capability、fixture expected，或需要第二control owner/cache/fallback，立即停止并回Contract review。不得为让测试通过改写accepted fixture、把control retention回写manifest、在Application维护shadow state，或把本刀扩成ResultResource目录迁移。

## 9. 开工顺序

先记录current失败测试；再修Domain projector签名；提取Application current-control验证/投影单路径并换向get/read/list/bind；修Memory Store current-control过滤；运行focused、full、strict与通用门；fresh review通过后同步accepted状态并精确checkpoint。下一份ResultResource core WO必须基于本刀accepted行为基线开工。

## 10. 验收记录

2026-08-25 已完成实现并验收。`projectResultResourceSnapshot`显式消费current retention与revision；统一current-control helper覆盖get/list/lazy read/bindForUse、create/regenerate、publish response-loss以及prepared/prompt published replay。get/read不泄漏manifest Session；list late purging/purged/expired/filter mismatch隐藏并保留under-filled page与Store cursor；bind guard使用current retention。Store captured Application error不穿透，除exact definite unavailable外统一reconciliation。Regenerate先用retained command inspection识别same-command published replay，published时successor lookup为0；non-published才检查successor，max revision仍在Attempt/inspection前拒绝。

Memory Store按authoritative current available control过滤；manifest initial retention、canonical bytes、digest、Port、fixture、public/API与runtime capability均未改。新增Memory composition黑盒与source-local controllable/corruptible harness，覆盖settled mutation/reopen、list late visibility、safe error context、definite/unknown/captured errors、停止位置、正文/写入0和独立literal guard oracle。

Focused `8 files / 1282 tests`、ITEM-04 full `102 files / 2607 tests`、Type Errors 0；strict保持accepted exact 26条foreign diagnostic且三份changed production source与新测试diagnostic为0；architecture=`ARCHITECTURE_VALID`；API baseline/candidate digest均为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`；docs与diff通过。Fresh A级implementation review在两轮定点纠正后最终Blocker/P1/P2=`0/0/0`。本WO按设计不重复运行RC/clean-installed package smoke，因为package/public/declaration/composition入口无变化；下一份ResultResource core WO承担RC与clean consumer门。
