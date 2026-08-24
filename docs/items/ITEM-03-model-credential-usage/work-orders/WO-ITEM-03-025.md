# WO-ITEM-03-025 Model Catalog module-local core 与 Admin registration dependency inversion

> 本 WO 是 R-D Model 整理的第一份生产切片。它建立真实、可执行的 Model Catalog core，并把 Admin 持久化组合归 adapter；不是创建空目录，也不是一次搬完整个 Model。产品行为、public/Port 产品 Contract、状态机、安全语义、canonical bytes和能力声明不得改变。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-025` / `CTR-ITEM-03-081` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh implementation correction review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-02-035`、`WO-ITEM-06-011`、`WO-ITEM-03-007`、`WO-ITEM-03-007-A`均`done/accepted` |
| 后继 | Model Resolution/Session-Operation-ResultResource/Function core；其后Policy/Effect/Approval→Tool→Agent→Host |
| 迁移分类 | `全新设计纠偏 + 直接迁移`；复用既有代码和测试，vendor copy=`0` |
| 风险等级 | `A`：Catalog Port、Admin write owner、错误边界和持久化行为同时受影响；fresh scoped review必须Blocker/P1=`0/0` |
| 完成等级 | `功能可用 / internal_implemented`：真实Catalog纵向闭环可组装；不宣称`composed/public/consumer_proven` |

## 1. 功能与目标

Model当前有72个生产TS文件、25875 LOC，flat `domain/application/ports`同时容纳Catalog、Credential、Resolution、Call、Usage、Budget和Network。整模块单刀会跨19个Admin依赖文件、12个旧ExactRef wrapper消费者与Model↔Host平台SCC，属于禁止的大爆炸迁移。

本刀只交付完整Model Catalog闭环：把Catalog必需的Model/Provider domain、Application和Port同时迁入module-local core；把混在Credential registration后的Model Admin段拆到adapter；同步真实消费者、测试和write-owner fixture。冻结基线为ITEM-03 `60 files / 662 tests`全绿，production architecture valid，API baseline matched。实现后这些行为与bytes必须等价。

## 2. 必要背景与系统边界

只创建有真实生产代码的路径：

```text
packages/sdk/src/model/
├── core/
│   ├── domain/model.ts
│   ├── domain/provider.ts
│   ├── application/model-admin.ts
│   ├── ports/model-admin.ts
│   └── index.ts
├── adapters/
│   └── model-catalog-admin-registration.ts
├── admin-registration.ts              # 只继续拥有Credential registration
└── public/model-catalog-p0-api.ts      # 仍是薄type-only surface
```

`provider.ts`必须同刀迁移，因为`model.ts`直接依赖它；让core反向读取旧flat domain不算完成。不开空`extensions/`或`testing/`。不迁Credential、Resolution、ModelCall、Usage/Budget、Network与现有Provider protocol adapters；不修Model↔Host SCC；不激活`@prologue/sdk/model`、Runtime facade或public capability；不改fixture expected和schema。

## 3. 架构位置与调用链

```text
public type consumer / same-module consumer
→ model/core/index.ts
→ core/application/model-admin.ts
→ core/ports/model-admin.ts
← adapters/model-catalog-admin-registration.ts
→ ITEM-06 Admin mutation/query/delete
→ existing AtomicStore / Clock / receipt
```

- core只依赖Kernel core/stable Kernel seam和同一Model core；不得依赖Admin、Host、Storage、Composition、adapter、public、testing、extension或foreign Application。
- 外国production consumer不得deep-import`model/core/domain|application|ports`；使用explicit core index或已有owner冻结的独立public/Port seam。
- core index只做named export，不使用`export *`，不导出adapter/public/testing。
- Adapter是raw Admin/Runtime DTO/error进入Model的唯一trust boundary。Core Port只收发Model-owned command/snapshot/page/receipt/error。
- 同一个Model资源仍只有既有ITEM-06 mutation ledger/Store/write owner；不得新建registry、cache、ledger、Store或兼容层。

## 4. 技术逻辑与 allowlist

允许修改生产路径：

```text
packages/sdk/src/model/core/{domain,application,ports}/**/*.ts
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/adapters/model-catalog-admin-registration.ts
packages/sdk/src/model/admin-registration.ts
packages/sdk/src/model/domain/{canonical-model,model-call,resolution}.ts
packages/sdk/src/model/application/{provider-adapter-registry,resolve-model}.ts
packages/sdk/src/model/ports/provider-adapter.ts
packages/sdk/src/model/adapters/{anthropic,openai,openai-compatible,openai-chat-completions-core}.ts
packages/sdk/src/model/public/model-catalog-p0-api.ts
```

上述额外consumer只允许更新`provider.ts`/Model Catalog canonical owner的import，不顺带重组其行为。允许更新ITEM-03相关测试import、新增`packages/sdk/test/item-03/model-core-boundary.test.ts`，并更新`packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json`中的Model writer与CAS source路径。允许同步本Item四份current design、本WO及accepted后的roadmap。

禁止修改package/export manifest、API baseline、Runtime/composition、Host/Storage/Rust、fixture expected value、Credential contract/behavior与其他Item设计。旧四条flat source必须物理删除且不保留re-export shim。

## 5. Contract

### CTR-ITEM-03-081

- **Surface：** source-internal `model/core/index.ts`，显式named export本切片的Model/Provider domain、Catalog application与Model-owned Port；不是package public export，旧四条flat source删除无shim。
- **输入 / 输出：** `core/ports/model-admin.ts`定义本域DTO：Catalog snapshot只含`ref/value/fingerprint/createdAtMs/updatedAtMs`；mutation receipt只含`receiptRef/ref/snapshot/commandFingerprint/changedFieldsDigest`；delete receipt只含`previousRef/tombstoneRef/commandFingerprint/mutationReceiptRef`；page只含`items/snapshotDigest/nextCursor?`。字段精确复用既有运行时值，不把`StablePage`、`AdminSnapshot`、`AdminMutationReceipt`、`AdminDeleteReceipt`或Host DTO alias进core。Model core的ExactRef读取/bytes改用Kernel core seam，所有canonical definition/filter/summary/purpose fingerprint bytes与snapshot/receipt projection逐字不变。
- **稳定错误：** Adapter组合现有Admin mutation/query/delete并把结果映射为本域DTO/error。raw AdminError/RuntimeHostError的closed decoder与逐码映射从旧Model domain移到adapter，成为唯一owner；core application只规范化已是`ModelAdminError`的错误，任何未知对象仍为`RECONCILIATION_REQUIRED`。既有错误码、retry/recovery、CAS/idempotency/cursor触点不变。
- **Mock / 消费方：** real Admin mutation/query/delete + AtomicStore/Clock；Resolution、ModelCall、Provider adapters与type-only public consumer。Mock不扩Host、durability或package capability声明；clean consumer继续观察原unavailable truth。
- **版本：** topology revision`1`；Model/Provider/catalog schema仍为`1`。新增shim/core反向边/第二decoder或改变public/Port产品Contract、bytes、状态机、安全/恢复语义均须Contract review。

## 6. 行为与边界

正常CRUD、list/cursor、purpose singleton bind/clear/get与Model/Provider validation逐字段不变。非法shape、accessor、Proxy、stale ref、CAS conflict、idempotency response-loss、tombstone、cursor drift、Storage/Clock unavailable和unknown result在原触点失败，不产生partial success。并发仍由同一Admin mutation ledger与expected revision裁决；crash/restart仍从同一AtomicStore、stored codec、tombstone和no-active-reference truth恢复。

本刀不新增I/O或持久状态，因此不存在数据迁移/回滚格式；路径切片若失败必须整体恢复，不能保留双owner或一半旧路径。Mock、Host安全、Provider attachment与network capability不因目录移动增强。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  packages/sdk/test/item-03/model-admin.test.ts \
  packages/sdk/test/item-03/model-resolution.test.ts \
  packages/sdk/test/item-03/model-call-options.test.ts \
  packages/sdk/test/item-03/model-catalog-p0-api.test.ts \
  packages/sdk/test/item-03/provider-contract.test.ts \
  packages/sdk/test/item-03/openai-adapter.test.ts \
  packages/sdk/test/item-03/anthropic-adapter.test.ts \
  packages/sdk/test/item-03/openai-compatible-adapter.test.ts \
  packages/sdk/test/item-06/write-owner.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/model/core/index.ts \
  packages/sdk/src/model/adapters/model-catalog-admin-registration.ts \
  packages/sdk/src/model/admin-registration.ts \
  packages/sdk/src/model/application/resolve-model.ts \
  packages/sdk/test/item-03/model-core-boundary.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Topology test必须用TypeScript AST + module resolution证明：四条legacy source不存在；core全部resolved production依赖只能落在以下closed exact allow set：`packages/sdk/src/model/core/**`、`packages/sdk/src/kernel/core/**`、`packages/sdk/src/kernel/identity.ts`、`packages/sdk/src/kernel/sha256.ts`，其余target一律拒绝。`kernel/runtime-error.ts`只允许adapter消费，core禁止；`kernel/admin/**`与未来`admin/core/**`、Host、Storage、Composition、Model adapters/public/testing/extensions及foreign Application都必须显式拒绝。扫描范围是全部foreign production source，不只foreign core，任何外国consumer deep-import `model/core/{domain,application,ports}`都失败。测试至少为static import、export-from、`import = require`、dynamic `import()`与`require()`各提供代表mutant并验证non-zero，不能靠路径拼写、alias或语法变体逃逸。另证明index explicit且不export adapter/public/testing；Model Catalog Admin registration/write owner唯一；旧`admin-registration.ts`不再含Model registration；raw Admin/Runtime decoder只在adapter；没有第二Store/ledger。

RC build与clean-installed-consumer real gate由同一coordinator按以下exact argv顺序执行：

```text
["node","scripts/build-sdk-rc.mjs","--scratch","<fresh canonical repository-external root>","--build-id","item-03-model-core"]
["node","scripts/test-clean-consumer.mjs","--candidate-root","<same external root>","--candidate-build-id","item-03-model-core","--candidate-locator-ref","<builder stdout rcCandidateLocatorRef literal>"]
```

`cwd=/Users/yijunwang/code/prologue`，每条timeout 180s，expected exit 0。`<...>`由coordinator在运行时替换为自己创建并持有的canonical absolute repository-external real root，以及第一条single-LF canonical JSON stdout中的实际`rcCandidateLocatorRef`，不是环境变量、shell expansion或可提交placeholder。Builder必须返回`status:"verified"`并形成accepted八文件candidate；consumer必须仅离线安装该tarball，21个public specifier resolution/declaration通过、implemented行按recipe执行、unavailable/Tauri-only行保持not_applicable，且不读取workspace source、不联网、不重建candidate。两条成功后coordinator删除外部root并用`lstat=ENOENT`证明cleanup；任何tarball/recipe/plan/API/capability identity漂移均失败。

因为Catalog尚未进入canonical Runtime composition，production composition smoke明确为N/A；不得为补证据偷改`facadeBound:false`。真实registration adapter + AtomicStore/Clock行为测试是本刀production实现证据。

Definition of Done：focused与ITEM-03全量不低于662 tests；strict、architecture、API、docs、diff、RC clean consumer全绿；core有真实生产代码；四条flat owner和旧Model registration清零；Blocker/P1=`0/0`。

## 8. 失败与恢复

如果实现要求改变public/Port产品Contract、canonical bytes、错误码、状态机、安全语义、Store/ledger owner或Runtime capability truth，立即停止并回到Contract review。失败不得靠scanner exemption、旧路径shim、cast-through Admin DTO、catch-all success或弱化fixture恢复绿色。未accepted前不得更新roadmap状态或创建checkpoint。

## 9. 开工顺序

1. 先迁Provider+Model pure domain并接Kernel ExactRef seam，跑domain/provider回归。
2. 定义Model-owned Port DTO，迁Application；拆出Model Admin adapter并从原registration移除Model段。
3. 原子更新全部真实consumer、测试路径与write-owner fixture；新增resolved topology oracle。
4. 跑focused、ITEM-03 full、strict、architecture/API/docs/diff与RC clean consumer。
5. fresh scoped review清零Blocker/P1后，由主Session同步状态、roadmap并精确checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。Model/Provider pure domain、Model Catalog application与Model-owned Port已原子迁入真实`model/core`，Model registration归`model/adapters/model-catalog-admin-registration.ts`；四条旧flat source与旧Model registration均已删除且无shim。Adapter对raw Admin/Runtime结果执行唯一closed projection，accessor、extra/sparse/non-frozen array与throwing Proxy均fail closed；topology oracle同时拒绝五类resolved import语法、computed/two-argument dynamic import、non-literal/aliased require与unresolved core edge。唯一Admin Store、ledger、CAS source和write owner保持不变，public/package/API/runtime capability truth未激活。

最终证据：focused `10 files / 136 tests`、ITEM-03 full `61 files / 674 tests`、strict TypeScript、architecture、API baseline、docs、diff、RC build与canonical external-root clean-installed consumer均通过；21个public specifier resolution/declaration通过，外部root清理后`lstat=ENOENT`。fresh implementation correction review最终Blocker/P1/P2=`0/0/0`。本切片达到`internal_implemented`，不代表整个Model模块或公开Runtime composition完成。

Post-acceptance correction（2026-08-25）：fresh后继依赖审计发现`resolve-model.ts`仍有一条会被运行时擦除、但被strict tsc拒绝的旧`./model-admin.js` type-only import。该consumer已改从`model/core/index.ts`消费`ModelAdminService`，并把全Model production module-resolution零悬空边加入topology gate；WO direct strict argv同步纳入该真实消费者。该纠偏不改变任何运行时行为、Contract、bytes或能力声明。
