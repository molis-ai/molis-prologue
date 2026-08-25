# WO-ITEM-03-034 Model network preparation boundary split

> 把已验收的 deterministic network intent/digest 收入 Model core，把 raw dependency capture 与 prepare/inspect/cancel factory 归入 adapter，并消除 legacy prepare-only Port 与 canonical Tauri Host Port 的同名冲突。除明确的内部 Port 改名与 ExactRef owner 收敛外，不改变行为、公开能力或成熟度。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-034` |
| 设计修订 | `4` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 执行阻塞 | 无；revision 4已实现并完成全部验收 |
| 验收状态 | `accepted`；fresh scoped A级实现终审Blocker/P1/P2=`0/0/0` |
| 直接前置 | `WO-ITEM-03-033 done/accepted`（`e76835af`）；`model/core/domain/timeouts.ts` owner 已稳定 |
| 后继 | `WO-ITEM-03-035`；只有本 WO accepted 后才可由主 Session解锁 |
| 迁移分类 | `机械归位 + 内部 Port 命名纠偏 + Kernel ExactRef 适配复用`；vendor copy=`0` |
| 风险等级 | `A`：prepare-only安全禁令、Host raw capture、digest/fingerprint、97个test consumer与canonical Host Port owner |
| 完成等级 | `功能可用 / internal_implemented`；production consumer=`0`，Runtime/public/package/composition成熟度不变 |

实现验收：25个旧source已删除并原子落位26个target；97个测试consumer全部换向。ITEM-03 focused `22 files / 213 tests`、ITEM-05 closure `76 files / 357 tests`、ITEM-03/05 full `232 files / 1816 tests`、exact/project strict、write-owner、architecture、API baseline、docs/diff与RC build均通过；canonical `/private/var/...` candidate root上的clean-installed 21-specifier consumer通过。最终fresh A级实现复核Blocker/P1/P2=`0/0/0`。本结论不解冻029、不提升network成熟度。

## 1. 功能与目标

当前25个已验收source仍散落在`model/domain|application|ports`：13个纯Domain intent/digest、9个捕获raw dependency并重建安全结果的wrapper，以及3个把Port声明与factory实现混在一起的legacy network文件。TypeScript AST静态图基线为25个singleton SCC、16条组内边、**0个外部production behavior/composition consumer**、97个static-import test consumer（ITEM-03 21份；ITEM-05 `run-function` 1份与prepared-attempt 75份）。本刀拆分后目标集合精确为26个文件（13 Domain + 9 wrapper + 1 Port + 3 factory）；唯一新增的production incoming投影是`model/core/index.ts`到14个core target的精确named-export边，排除26-target内部边与这14条projector边后，外部production behavior/composition consumer仍须为0。因此本刀只完成Model内部结构收口，不能声称network已composed、public或consumer-proven。

现有`model/core/ports/model-network-host.ts#ModelNetworkHostPort`是028已验收、由Host contract和Tauri adapter消费的canonical production transport Port；legacy`model/ports/network-host.ts`又声明了另一个不同语义的`ModelNetworkHostPort`。本刀必须把legacy prepare-only声明改名为唯一`ModelNetworkPreparationPort`，不得保留别名、shim或第二声明。canonical 028 Port及Tauri adapter逐字不改。

目标是：13个确定性source归core Domain；9个raw wrapper归network-preparation adapter；3个混合文件拆成一个core Port声明文件与三个adapter factory；全部真实consumer同切片换向并删除25个旧路径。八个ExactRef触点统一使用Kernel core ExactRef decoder，移除Admin import与本地ExactRef grammar。除此之外，CTR-ITEM-03-027～042既有输入、输出、错误、调用顺序、异步、digest、prepare/inspect/cancel与安全行为逐字不变。

非目标：不实现或解冻029；不新增Host attachment、network execute、Provider调用、composition、public/package export、Runtime registration、fixture或功能；不改`model/core/ports/model-network-host.ts`、`host/tauri/model-network.ts`、Host contract、Rust、Function production、Operation/ResultResource/Usage；不合并已有Domain算法或adapter stage，不机会式重写5,168行accepted逻辑。

## 2. 必要背景与系统边界

本刀的必要背景是033已accepted、029与M2新功能继续冻结，且当前network preparation只有测试消费者、没有production behavior/composition consumer。canonical 028 Tauri-facing Port、Host/Tauri/Rust、public/API与Runtime capability均是不可跨越的系统边界；本刀只整理Model内部accepted实现及其测试消费者。

## 3. 架构位置与调用链

十三个旧Domain文件原名迁入`packages/sdk/src/model/core/domain/`：

```text
dispatch-prepare-intent.ts
dispatch-route-auth-intent.ts
dispatch-route-header-intent.ts
dispatch-route-intent.ts
dispatch-route-profile-intent.ts
network-dispatch-fingerprint.ts
network-guard-digest.ts
network-preparation-digests.ts
network-preparation-receipt-digest.ts
network-request-digest.ts
prepared-attempt-execute-intent-bound.ts
prepared-attempt-execute-intent.ts
prepared-attempt-model-call.ts
```

九个旧Application wrapper原名迁入`packages/sdk/src/model/adapters/network-preparation/`：

```text
dispatch-prepare.ts
dispatch-route-auth-prepare.ts
dispatch-route-header-prepare.ts
dispatch-route-prepare.ts
dispatch-route-profile-prepare.ts
prepared-attempt-intent-network-prepare.ts
prepared-attempt-intent-profile-prepare.ts
prepared-attempt-network-host-prepare.ts
prepared-attempt-request-prepare.ts
```

三个旧混合Port文件拆分为：

```text
model/core/ports/model-network-preparation.ts
model/adapters/network-preparation/host-prepare.ts
model/adapters/network-preparation/host-inspect.ts
model/adapters/network-preparation/host-cancel.ts
```

`model-network-preparation.ts`只拥有原有prepare/inspect/cancel DTO、result和Port声明，不得包含factory、`createRuntimeHostError`、raw dependency capture或I/O。原`ModelNetworkHostPort`唯一改名为`ModelNetworkPreparationPort`；`ModelNetworkHostInspectPort`与`ModelNetworkHostCancelPort`名称及方法形状保持，三者的prepare/execute/inspect/cancel签名逐字段不变。三个factory保留`createModelNetworkHostPrepare|Inspect|Cancel`名称与runtime行为，但从adapter文件导出，并分别返回上述core Port类型。不得导出`ModelNetworkHostPort`别名。

`model/core/index.ts`使用named exports投影十三个Domain source的全部既有exported declarations、`ModelNetworkPreparationPort`与其prepare DTO/result、既有inspect/cancel DTO/result/Port；不得`export *`，不得导出十二个adapter factory。Core内部只用direct relative source import，不经`core/index.ts`自引；core只依赖same-module core，以及Kernel稳定原语的精确owner：`kernel/core/index.ts`的ExactRef decoder/type、ITEM-05唯一`kernel/canonical-json.ts#encodeCanonicalJsonValueV1`、ITEM-02唯一`kernel/sha256.ts#sha256Digest`与既有稳定Kernel types。后两条是accepted cross-module runtime primitive direct import，不是scanner豁免，不得复制算法、改由Model包装或扩大到任意`kernel/**`。Adapter可依赖Model core及同一network-preparation adapter family，core不得反向依赖adapter/extension/public/testing/composition/Host/Admin/Storage。

`core/application`、extension与独立testing source在本刀均`N/A`：没有新的Model Application use case、可选能力或TestKit owner；现有测试继续位于`packages/sdk/test`。

调用链保持为：validated input进入Model core的deterministic intent/digest；需要raw dependency的prepare/inspect/cancel由network-preparation adapter捕获并调用dependency；结果再被adapter closed-project为既有Model result。core不触达Host、Storage、public、composition或Runtime registry。

## 4. 技术逻辑

执行时先建立26-target集合并迁移13个Domain，再拆出1个core Port与3个adapter factory、迁移9个wrapper；随后原子换向97个测试consumer并删除25个旧source。ExactRef与digest owner收敛必须在同一切片完成，不能留下新旧双路径。允许修改范围见§6，具体调用/错误/identity规则见§5。

## 5. Contract

### CTR-ITEM-03-089

Network preparation module-core consolidation。

- **Surface：** source-internal core Domain与Port named exports；adapter direct source保留十二个既有factory。无`@prologue/sdk`或public subpath新增；API Report、Runtime registry、composition与capability availability不变。
- **Port owner：** canonical 028 `model/core/ports/model-network-host.ts#ModelNetworkHostPort`是唯一同名声明并保持不变；legacy prepare-only aggregate改为`ModelNetworkPreparationPort`，无alias/shim。两者Contract不同且不得合并。
- **输入 / 输出：** CTR-ITEM-03-027～042的closed input、frozen output、schema 1、route/profile/ref/digest、三类timeout、inspect/cancel status/reason与call count不变。`routeKey`仍只允许OpenAI与Anthropic；compatible保持unavailable。
- **稳定错误：** factory dependency缺失、非own-data method、accessor/Proxy/错误shape继续抛安全`RUNTIME_OPTIONS_INVALID`；调用抛错、Promise rejection、malformed dependency result与业务输入非法继续映射无cause/context泄漏的`MODEL_INPUT_INVALID`。`execute` stub对任意输入仍稳定返回`MODEL_INPUT_INVALID`且dependency call=`0`。
- **调用与异步：** 十个prepare/compile dependency method在factory时捕获，以既有`.call(dependency,payload)`保持original receiver；每个stage至多调用一次，既有同步值、Promise resolve与Promise reject的返回时序/映射不变。`inspectNative`/`cancelNative`是factory options里的同步callback，不声明options object receiver，仍作为captured callback恰好调用一次；其throw或Promise-like/malformed result安全映射`MODEL_INPUT_INVALID`。inspect/cancel只在输入通过后调用，不dispatch、不重放。
- **安全：** `providerEffect=0`；JS不产生或泄漏origin、URL、path、authorization、credential、正文或额外header；prepare-only路径不执行network/provider，不调用canonical Host `execute()`。unknown继续unknown，结果不确定时不自动重放。
- **Mock / 消费方：** 97个既有static-import测试consumer原子换向并补窄行为保持断言；production behavior/composition consumer保持0。Mock不因此声称Host、network、durability或recovery能力。
- **版本：** wire、schema、fixture、digest tag、FRAME、字段顺序、preimage、fingerprint与canonical bytes全部不变；唯一source-level命名变化是collision correction `ModelNetworkHostPort → ModelNetworkPreparationPort`。

### ExactRef与digest owner

八个ExactRef触点——`network-dispatch-fingerprint.ts`、`network-guard-digest.ts`、`network-preparation-receipt-digest.ts`、`network-request-digest.ts`、`prepared-attempt-model-call.ts`、`prepared-attempt-execute-intent-bound.ts`、`host-inspect.ts`与`host-cancel.ts`——必须调用`kernel/core/index.ts#decodeExactRefV1`并先检查`status`。所有decoder `invalid`都只映射既有安全`MODEL_INPUT_INVALID`，且下游dependency/digest调用为0。可观察ref语义逐项冻结：四个digest Domain只消费decoder的fresh frozen ref做内部canonical encoding，不返回ref；`prepared-attempt-model-call.ts`只验证、不返回ref；`prepared-attempt-execute-intent-bound.ts`用decoder验证，但成功结果中的`operationRef`与`attemptRef`必须继续分别`===` caller传入对象；`host-inspect.ts`与`host-cancel.ts`把input `attemptRef`替换为decoder fresh frozen copy后传给native，不能直传caller object；inspect对native active/terminal返回的`dispatchReceiptRef`也使用decoder fresh frozen copy并放入frozen result，cancel result不含ref。不得使用`kernel/admin/exact-ref.ts`、复制`kind/id/revision` regex/parser、为同一grammar建wrapper，或未判status读取`.value`。

四个digest Domain继续只调用accepted `kernel/canonical-json.ts#encodeCanonicalJsonValueV1`与`kernel/sha256.ts#sha256Digest`。ExactRef decoder替换不得改变进入canonical JSON的字段、值、顺序、FRAME、domain tag或preimage，既有literal digest必须逐字相等；Kernel ExactRef canonical bytes不得进入任何network digest preimage。

本刀不新增Store、Clock、random、CAS、ledger或durable write，因此rollback、stateful concurrency与crash replay为`N/A`；仅继承既有inspect/cancel对known/active/terminal/unknown的投影与no-replay语义。

## 6. 行为与边界

除legacy内部Port collision改名与ExactRef canonical owner收敛外，所有可观察行为均以当前482-test closure和literal digest为基线保持。任何需要改变public/Port方法、状态机、安全、wire、fixture、错误优先级或能力成熟度的发现都不属于本WO，必须停止并回到Contract review。

### 修改范围

Production/source allowlist：

```text
packages/sdk/src/model/domain/{上述13文件}.ts                              # 删除
packages/sdk/src/model/application/{上述9文件}.ts                         # 删除
packages/sdk/src/model/ports/{network-host,network-host-inspect,network-host-cancel}.ts # 删除
packages/sdk/src/model/core/domain/{上述13文件}.ts                         # 新路径
packages/sdk/src/model/core/ports/model-network-preparation.ts             # 声明owner
packages/sdk/src/model/adapters/network-preparation/{上述9文件}.ts         # 新路径
packages/sdk/src/model/adapters/network-preparation/{host-prepare,host-inspect,host-cancel}.ts
packages/sdk/src/model/core/index.ts
```

Test allowlist：

```text
packages/sdk/test/item-03/{dispatch-prepare-intent,dispatch-prepare,
  dispatch-route-auth-prepare,dispatch-route-header-prepare,dispatch-route-prepare,
  dispatch-route-profile-prepare,model-network-dispatch-fingerprint,
  model-network-guard-digest,model-network-host-cancel,model-network-host-inspect,
  model-network-host-prepare,model-network-preparation-digests,
  model-network-preparation-receipt-digest,model-network-request-digest,
  prepared-attempt-execute-intent-bound,prepared-attempt-execute-intent,
  prepared-attempt-intent-network-prepare,prepared-attempt-intent-profile-prepare,
  prepared-attempt-model-call,prepared-attempt-network-host-prepare,
  prepared-attempt-request-prepare}.test.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
packages/sdk/test/item-05/run-function.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-*.test.ts
```

测试除`model-core-boundary.test.ts`新增topology/mutant外，默认只改import、type name、source URL/path与source oracle；允许在现有21个ITEM-03测试内新增本WO要求的窄行为保持断言：八触点ref identity/frozen-copy、decoder invalid→`MODEL_INPUT_INVALID`且dependency call=0、十个prepare/compile seam的original receiver与sync/Promise resolve/reject、两个native callback的sync/throw/malformed-result。不得修改fixture、既有case/expected literal或调用数。Docs allowlist为ITEM-03 `README.md/plan.md/contract.md/behavior.md`与本WO；current surface路径必须更新，历史accepted WO保留历史路径。GOAL/roadmap只由主Session在设计ready与accepted时串行同步。

禁止修改canonical 028 Port/Tauri Host、Host contract、Rust、package/public/Runtime/composition、Function production、fixture、requirements/architecture与029。

## 7. 验收

基线为ITEM-03 network focused `21 files / 125 tests`、ITEM-05 closure `76 files / 357 tests`、ITEM-03/05 full `232 files / 1783 tests`。实现后运行：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03/dispatch-prepare-intent.test.ts \
  packages/sdk/test/item-03/dispatch-prepare.test.ts \
  packages/sdk/test/item-03/dispatch-route-prepare.test.ts \
  packages/sdk/test/item-03/dispatch-route-*-prepare.test.ts \
  packages/sdk/test/item-03/model-network-{dispatch-fingerprint,guard-digest,host-cancel,host-inspect,host-prepare,preparation-digests,preparation-receipt-digest,request-digest}.test.ts \
  packages/sdk/test/item-03/prepared-attempt-{execute-intent-bound,execute-intent,intent-network-prepare,intent-profile-prepare,model-call,network-host-prepare,request-prepare}.test.ts \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-05/run-function.test.ts \
  packages/sdk/test/item-05/run-product-function-prepared-attempt-*.test.ts \
  --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 packages/sdk/test/item-05 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false \
  --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext \
  --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames \
  --resolveJsonModule --skipLibCheck false --types node,vitest \
  packages/sdk/src/model/core/domain/{dispatch-prepare-intent,dispatch-route-auth-intent,dispatch-route-header-intent,dispatch-route-intent,dispatch-route-profile-intent,network-dispatch-fingerprint,network-guard-digest,network-preparation-digests,network-preparation-receipt-digest,network-request-digest,prepared-attempt-execute-intent-bound,prepared-attempt-execute-intent,prepared-attempt-model-call}.ts \
  packages/sdk/src/model/core/ports/model-network-preparation.ts \
  packages/sdk/src/model/adapters/network-preparation/*.ts \
  packages/sdk/src/model/core/index.ts
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-write-owners.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh canonical repository-external root>' --build-id item-03-034-network-preparation
node scripts/test-clean-consumer.mjs --candidate-root '<same external root>' --candidate-build-id item-03-034-network-preparation --candidate-locator-ref '<builder stdout rcCandidateLocatorRef literal>'
```

`model-core-boundary.test.ts`必须用TypeScript AST+module resolution证明：25个旧file/specifier/shim/unresolved import为0；26-target常量逐项覆盖`13+9+1+3`且全部存在，少任一target的mutant失败；97个static test consumer全部换向；排除26-target内部边与`model/core/index.ts`精确14条named-export projector边后，外部production behavior/composition incoming consumer仍为0；13个Domain与1个core Port各有且只有一条index projector边，adapter factory不从core index导出；core自引index、core→adapter/extension/public/testing/composition/Host/Admin/Storage与跨模块Application deep import为0；Model core只允许same-module core和本WO列明的精确Kernel stable primitive owners，`canonical-json.ts`/`sha256.ts`不是通配豁免；`ModelNetworkHostPort`只在canonical 028文件声明，`ModelNetworkPreparationPort`只在新Port文件声明且无alias；Port文件无factory/runtime error/raw capture；八个触点的Admin ExactRef与本地ExactRef grammar为0，Kernel decoder均判status；全部26个target均为singleton SCC，不存在多节点SCC。

Mutant至少覆盖：旧static/dynamic/import-equals/require shim；26-target集合漏任一文件；漏迁ITEM-03或ITEM-05 consumer；core经index自引；core反向import adapter/Host/Admin或未列明Kernel source；core index少/多projector或导出adapter factory；第二`ModelNetworkHostPort`声明/alias；Port文件混入factory；八个触点任一Admin ExactRef、本地`kind/id/revision` parser或unchecked Kernel decode复入；bound结果改用decoder copy而丢失caller ref identity；inspect/cancel把caller ref直传native或返回未frozen native ref；decoder invalid仍调用dependency；prepare path调用execute/network；十个prepare/compile seam任一receiver丢失或sync/Promise resolve/reject映射漂移；native callback throw/Promise-like结果泄漏；compatible route被接受；四个digest Domain任一canonical input字段/值、tag、FRAME、preimage或literal digest发生变化；package/public/Runtime/composition新增attachment。行为类mutant必须由相应黑盒测试失败，架构类mutant由topology gate失败。

Definition of Done：既有behavior closure `482/482`与新增topology/mutant、ITEM-03/05 full、exact strict与project typecheck、write-owner、architecture、API、docs/diff、RC build与clean-installed consumer全绿；旧路径/shim、重复Port owner、八个触点的Admin/私有ExactRef grammar、core反向边、漏迁consumer与production attachment均为0；四组literal digest、fixture、调用数、receiver、async/error、prepare-only与inspect/cancel no-replay行为不变；fresh A级实现review Blocker/P1=`0/0`。Accepted只完成内部topology与owner收敛，不解冻029、不升级network capability；035仍由主Session串行解锁。

## 8. 失败与恢复

若实现需要修改canonical 028 Port/Tauri Host、public/API、wire/fixture/digest、除显式内部Port改名外的Port方法、错误、prepare/inspect/cancel行为、029或Function production，立即停止并回设计。失败只能修复路径、依赖方向、ExactRef owner、collision rename或本WO topology，不能用shim、barrel、scanner exemption、第二decoder或扩大功能恢复绿色。

迁移中断必须恢复25个source与97个consumer到同一旧基线，不能留下新旧双路径、partial core index或Port声明/实现再次混放。无durable写入，数据恢复`N/A`。

## 9. 开工顺序

1. 冻结API、25-source graph、97-consumer closure与focused/full baseline；2. 建core Domain、collision-free core Port和adapter目标，同步Kernel ExactRef owner；3. 原子换向97个test consumer并删除25个旧路径；4. 更新current Item surface路径并补topology/mutant；5. 跑focused→full→strict/static→RC/clean consumer；6. fresh A级实现review；7. 主Session验收、同步状态并创建本地main checkpoint后才进入035。
