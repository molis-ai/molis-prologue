# WO-ITEM-04-022 ResultResource semantic core / operation-resource-use adapter inversion

> 本 WO 是 R-D Session 模块第五刀。它把 ResultResource lifecycle、retention、prepared/prompt resource compiler、semantic Ports与current-control行为收进module-local core；把Operation/Storage reference transaction实现归唯一adapter，把Memory实现归Session testing；同步全部真实consumer并删除14条旧flat source，无shim。本刀以accepted 021为行为基线，只做边界反转、重复owner收敛与必要的Operation DI换向。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-022` / `CTR-ITEM-04-118` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh A级implementation review最终Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-02-035`、`WO-ITEM-04-004-B`、`WO-ITEM-04-007`与`007-B/C/D/E/F/G/H/I/J/K`、`WO-ITEM-04-008/010/017/019/020/021`均`done/accepted` |
| 后继 | Operation Application/repository inversion → ModelCall typed composition |
| 迁移分类 | `直接迁移 + 边界反转 + 重复decoder/classifier/owner收敛`；vendor copy=`0` |
| 风险等级 | `A`：ResultResource/Retention控制流、Operation dispatch-use transaction与103个测试consumer发生物理换向 |
| 完成等级 | ResultResource internal Domain/Application/semantic Ports/Storage adapter/testing slice达到`功能可用`；不提升native/composed/public/consumer_proven maturity |

## 1. 功能与目标

当前ResultResource production owner散落在flat `domain/application/ports`：semantic Store Port直接引用Host Clock type；`resource-use.ts`同时定义ResultResource DTO、Operation aggregate codec与Storage transaction adapter；Memory实现位于全局testing flat目录；prepared/prompt compiler仍反向依赖Kernel Admin validator；kind/purpose又各自复制closed classifier。结果是ResultResource core无法独立组装，Operation通过raw Storage transaction构造adapter，Session内仍存在跨层SCC与重复durable owner。

本刀形成一条可组装边界：core拥有manifest/control、current-retention lifecycle、prepared/prompt compiler、Application与semantic Ports；adapter拥有Operation aggregate encoding和raw Storage transaction；testing拥有Memory maps/ports。021冻结的snapshot、list、expiry、guard与published replay行为必须原样迁移。所有真实consumer同刀改写，旧路径物理删除。

## 2. 必要背景与系统边界

`WO-ITEM-04-021`已纠正manifest initial retention与current control漂移，成为本刀不可回退的行为基线。`WO-ITEM-04-011`仍blocked，故本刀不实现native encrypted ResultResource ledger/codec；Memory继续只证明semantic parity/process-memory reopen。Operation aggregate已在core，但Operation Application/repository仍flat，故本刀只建立一个临时Operation-owned dispatch-use fence seam，下一刀再随Operation Application/repository整体归位。

## 3. 架构位置与调用链

```text
packages/sdk/src/session/
├── core/
│   ├── domain/{result-resource,result-resource-classification,result-resource-retention,
│   │           prepared-input-write-intent,prepared-input-persist-record,prompt-intent-resource}.ts
│   ├── application/{result-resource-service,result-resource-retention}.ts
│   ├── ports/{result-resource-prerequisites,result-resource-use,result-resource-store,
│   │         result-resource-retention}.ts
│   └── index.ts
├── adapters/operation-resource-use.ts
└── testing/memory-result-resource.ts

public/Function/Operation/testing consumer
→ session/core/index.ts
→ ResultResource core Application/Domain/Ports

testing composition
→ adapters/operation-resource-use.ts
→ Operation repository codec + Storage ResourceReferenceTxnPort
```

Core只可依赖Kernel稳定原语与same-core source；其中ExactRef closed decode/encoding须通过`kernel/core/index.ts`。禁止Host、Storage、Kernel Admin、adapter/public/testing/composition或flat Operation Application/repository。Adapter可依赖core、Operation service/repository、Kernel与Storage；Operation Application不得反向依赖adapter/Storage。

## 4. 技术逻辑

### 4.1 Exact source与consumer allowlist

新增/迁入15条source：

```text
packages/sdk/src/session/core/domain/result-resource.ts
packages/sdk/src/session/core/domain/result-resource-classification.ts
packages/sdk/src/session/core/domain/result-resource-retention.ts
packages/sdk/src/session/core/domain/prepared-input-write-intent.ts
packages/sdk/src/session/core/domain/prepared-input-persist-record.ts
packages/sdk/src/session/core/domain/prompt-intent-resource.ts
packages/sdk/src/session/core/application/result-resource-service.ts
packages/sdk/src/session/core/application/result-resource-retention.ts
packages/sdk/src/session/core/ports/result-resource-prerequisites.ts
packages/sdk/src/session/core/ports/result-resource-use.ts
packages/sdk/src/session/core/ports/result-resource-store.ts
packages/sdk/src/session/core/ports/result-resource-retention.ts
packages/sdk/src/session/adapters/operation-resource-use.ts
packages/sdk/src/session/testing/memory-result-resource.ts
packages/sdk/src/session/core/index.ts
```

允许更新九条production/testing source；前八条是旧ResultResource路径的完整外部consumer，第九条只把现有Operation codec开放给adapter/testing复用：

```text
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/application/recovery-classifier.ts
packages/sdk/src/session/application/recovery-status.ts
packages/sdk/src/session/ports/recovery-status-source.ts
packages/sdk/src/session/public/preparation-receipts.ts
packages/sdk/src/testing/item-04-memory/coordinator.ts
packages/sdk/src/testing/item-04-memory/session-operation.ts
packages/sdk/src/testing/session-operation-resource.ts
packages/sdk/src/session/ports/operation-repository.ts
```

删除无shim的旧14条source：`session/domain/{result-resource,result-resource-retention,result-resource-kind,result-resource-purpose,prepared-input-write-intent,prepared-input-persist-record,prompt-intent-resource}.ts`、`session/application/{resource-service,resource-retention}.ts`、`session/ports/{resource-prerequisites,resource-use,resource-store,resource-retention}.ts`、`testing/item-04-memory/resource.ts`。

测试allowlist为104条：ITEM-04以下16个ResultResource直接consumer：`memory-parity`、`operation-dispatch-use`、`prepared-input-persist-record/read/recover/write-intent/write`、`prompt-intent-resource`、`resource-gc-purge`、`resource-retention-control-seed`、`result-resource-kind/p0-api/purpose/retention-projection/use-binding/result-resource`；ITEM-05精确87个旧路径consumer（`run-function`、全部75个`run-product-function-prepared-attempt-*`、全部11个`run-product-function-prompt-*`）；另有`session-core-boundary.test.ts` topology owner。只改imports/source locator/export inventory/topology assertion；fixture JSON与行为expected不改。

`operation-repository.ts`只允许把现有唯一aggregate kind与`CanonicalStoreCodec<OperationStoredRecordV1>`对象改为named internal export，并让既有`encodeOperationStoredRecordV1`委托同一对象；不得改变codec implementation/bytes/error/repository行为。禁止修改其他Host/Storage implementation、package/public entrypoint、API baseline、fixture JSON、Rust/native、其他Item或历史accepted WO。

### 4.2 Core语义、classification与ExactRef

- Domain保留manifest/control closed validation、snapshot/proposal、manifest/command/use/batch digest、retention/purge/GC纯函数以及prepared/prompt deterministic compiler；021的current retention projector签名与Application控制顺序原样迁移。
- `result-resource-kind.ts`与`result-resource-purpose.ts`合并为`result-resource-classification.ts`，共享private descriptor-safe reader，但保留两个独立exact one-key input/output verdict；两套literal type改为canonical `ResultResourceKind/ResultResourceUsePurpose` alias，不保留第二union owner。
- 所有raw ExactRef closed decode委托`kernel/core/index.ts#decodeExactRefV1`并fresh freeze；prepared/prompt compiler不再依赖`kernel/admin/exact-ref.ts#canonicalExactRefBytes`。Retention的accepted framed ref encoder与manifest/use/preimage bytes不改。
- `result-resource-store.ts`删除Host `ClockReading` type import，改用source-private readonly三字段结构`wallTimeMs/monotonicMs/clockFingerprint`；字段、durable relation、restart复用与runtime值不变，不export第二Clock type/validator。

### 4.3 Semantic use Port与Operation adapter

`core/ports/result-resource-use.ts`只导出：

```text
ResultResourceUseBinding
ResultResourceUseBindingPort
ResourceUsePurposeV1        # alias ResultResourceUsePurpose
OperationDispatchResourceUseV1
```

旧`ResourceUseStateV1/ResourceUseRecordV1/ResourceUseInspectPort`无production consumer且复制Storage durable owner，删除。Operation fence input/Port/close input与raw transaction types不进入ResultResource core。

`operation-service.ts`定义并导出临时Operation-owned `OperationDispatchUseFencePort`（commit/close的字段、record/envelope、Clock、fingerprint逐字段沿用旧Contract）。Factory从可选`resourceReferenceTxn`改为可选`resourceUseFence`；它只从`session/core/index.ts`消费ResultResource digest/binding/purpose/dispatch DTO，不import adapter或Storage。Hostile/missing capability仍在factory边界映射`RUNTIME_OPTIONS_INVALID`，无resource-use、response-loss、commit/close error行为不变。

`session/ports/operation-repository.ts`继续是Operation aggregate codec唯一owner，并新增internal named exports `OPERATION_AGGREGATE_KIND_V1`与`OPERATION_STORED_RECORD_CODEC_V1`；它们只是把当前private常量/codec对象开放给同模块adapter/testing复用，bytes、closed decode、Host error与repository行为不变。

`adapters/operation-resource-use.ts`是production Operation raw `ResourceReferenceTxnPort`翻译的唯一owner：复用上述canonical codec，拥有stored-envelope投影、safe error mapping及commit/close/inspect method capture；只export`createOperationDispatchUseFence`，mapping与inspect interface均private。`testing/session-operation-resource.ts`在Application外用raw txn+namespace构造adapter后注入Operation service。下一刀将临时Port随Operation Application/repository迁core，本刀不搬repository主体。

Testing是明确例外而不是production第二owner：`testing/item-04-memory/session-operation.ts`继续拥有同generation的raw Memory txn wrapper；它必须复用`OPERATION_STORED_RECORD_CODEC_V1`完成Atomic↔txn同步，删除local aggregate kind/codec、`isOperationStoredRecord`与手写`JSON.parse` decoder。`testing/memory-result-resource.ts`继续直接消费同一raw txn的`putPublishedHead/inspectOpen/preparePublishedPurge`，从而保持publish/purge/reference-close/control CAS/command fact原子关系；不得调用Operation commit/close，也不得编码/解码Operation aggregate。`testing/session-operation-resource.ts`把同一个wrapped txn分别注入ResultResource Memory testing authority和production fence adapter，generation/fault/replay/call count不变。

### 4.4 Exact exports与index

各moved source保留current named exports，除本节明确删除/移动的resource-use types。Classification source exact导出两classifier与各自Value/Result/canonical alias共8项；adapter exact一个factory；testing exact `createMemoryResourceMaps/createMemoryResourcePorts/MemoryResourcePorts/CreateMemoryResourceInput/MemoryResourceMaps`。Operation repository新增且仅新增`OPERATION_AGGREGATE_KIND_V1`与`OPERATION_STORED_RECORD_CODEC_V1`两个internal value export，现有`encodeOperationStoredRecordV1`保留且委托该codec。

`core/index.ts`显式导出全部ResultResource core Domain/Application/Port named exports，不使用`export *`，并确保Operation可消费：

```text
computeResultResourceBatchGuardDigest
computeResultResourceUseGuardDigest
ResultResourceUsePurpose / ResourceUsePurposeV1
ResultResourceUseBinding / ResultResourceUseBindingPort
OperationDispatchResourceUseV1 / Sha256Digest
```

`ResultResourceReadStream`只从prerequisites导出；`ResultResourceGcReceipt/ResultResourceSessionPurgeImpact/ResultResourceSessionPurgePort`只从retention Port导出。Index禁止adapter/testing/raw Storage/Operation临时Port/private ExactRef decoder/private Clock alias；core内部不得import自己的index。

### 4.5 Owner、SCC与strict债务

Topology gate必须证明：旧14 source/specifier/unresolved edge/shim为0；core→Host/Storage/Admin/adapter/public/testing/composition/flat Operation为0；Operation Application→adapter/Storage为0；production Operation raw txn翻译只在adapter；raw Memory txn只在两份testing authority/composition中出现且ResultResource testing不得调用Operation commit/close；Operation codec只在repository定义，adapter/testing只复用其named codec；testing local codec/parser为0；Kernel Admin ExactRef edge为0；raw ref decoder、kind/purpose union、manifest/control validator、manifest/use/batch/retention preimage、Store publish、retention mutation与Memory adapter各一owner；production多节点SCC为0；021 current-control helper无复制。

Accepted broad strict基线为exact26：`operation-service.ts TS2379×1+TS2322×1+TS2339×6`、旧`resource-retention.ts TS2379×7+TS2375×3`、`preparation-stage-proposal.ts TS2322×5`、旧`resource-use.ts TS7006×3`。本刀修复迁入Retention Application十条exact-optional债务与adapter三条implicit-any；不得越界修Operation/Preparation。最终broad exact13只剩Operation 8与Preparation 5，所有moved/changed source diagnostic为0。

## 5. Contract

### CTR-ITEM-04-118

- **Surface：** source-internal ResultResource core Domain/Application/semantic Ports、Operation reference transaction adapter与Memory testing owner；旧14 flat specifier删除无shim；Operation factory DI owner从raw txn换成semantic fence；Operation repository把既有aggregate kind/canonical codec开放为internal named export供adapter/testing复用；package/public named value surface不变。
- **输入 / 输出：** ResultResource/Retention/Store/Operation dispatch-use所有accepted字段逐字段不变；021 snapshot/list/read/bind/replay current-control输入输出不变；adapter codec/receipt bytes不变。
- **稳定错误：** ResultResource、Retention、Operation、Storage既有closed error与safe context不变；raw txn error只由adapter映射，core不得看见Host/Storage error。
- **Mock / 消费方：** ITEM-04 Memory/TestKit、Operation/Recovery/Preparation public types、103个direct tests、Function Item-05消费者与clean-installed SDK；native ResultResource Store仍unavailable。
- **Owner：** Domain/Application/semantic Ports、production Operation transaction adapter、Operation repository canonical codec、Memory raw transaction/testing adapter各一owner；testing不定义第二Operation parser/codec。
- **版本：** topology revision`1`；schema/wire/digest/preimage/public/API/runtime capability版本不变。

## 6. 行为与边界

### BEH-ITEM-04-039

相同manifest/control/command/Clock/Session/Attempt/Store/transaction schedule与fault plan在重组前后必须产生逐字段相同snapshot/page/receipt/error/call count、逐字节相同manifest/control/command/use/batch/retention/Operation codec与相同staging/publish/response-loss/CAS/expiry/list late visibility/bind/replay/purge/GC/restart结果。旧14 source、core反向边、Kernel Admin ExactRef边、Operation Application→adapter/Storage边、production Operation raw txn第二翻译、testing local Operation codec/parser、重复ref/classifier/write owner和多节点SCC为0；Memory ResultResource仍与Operation repository/readWindow共享同generation/raw transaction；public/API/runtime maturity不变。

## 7. 验收

Focused运行§4.1所列16个ITEM-04 direct tests，另加`operation-service.test.ts`；full affected运行ITEM-04与ITEM-05全量。Topology运行`session-core-boundary.test.ts`并覆盖旧路径、reverse edge、Port leakage、raw parser、Admin import、duplicate classifier/codec/writer、Host Clock type、Operation adapter import、missing/extra export、unresolved edge与SCC mutants。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-04/operation-dispatch-use.test.ts \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/prepared-input-persist-record.test.ts \
  packages/sdk/test/item-04/prepared-input-read.test.ts \
  packages/sdk/test/item-04/prepared-input-recover.test.ts \
  packages/sdk/test/item-04/prepared-input-write-intent.test.ts \
  packages/sdk/test/item-04/prepared-input-write.test.ts \
  packages/sdk/test/item-04/prompt-intent-resource.test.ts \
  packages/sdk/test/item-04/resource-gc-purge.test.ts \
  packages/sdk/test/item-04/resource-retention-control-seed.test.ts \
  packages/sdk/test/item-04/result-resource-kind.test.ts \
  packages/sdk/test/item-04/result-resource-p0-api.test.ts \
  packages/sdk/test/item-04/result-resource-purpose.test.ts \
  packages/sdk/test/item-04/result-resource-retention-projection.test.ts \
  packages/sdk/test/item-04/result-resource-use-binding.test.ts \
  packages/sdk/test/item-04/result-resource.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/session/core/domain/result-resource.ts \
  packages/sdk/src/session/core/domain/result-resource-classification.ts \
  packages/sdk/src/session/core/domain/result-resource-retention.ts \
  packages/sdk/src/session/core/domain/prepared-input-write-intent.ts \
  packages/sdk/src/session/core/domain/prepared-input-persist-record.ts \
  packages/sdk/src/session/core/domain/prompt-intent-resource.ts \
  packages/sdk/src/session/core/application/result-resource-service.ts \
  packages/sdk/src/session/core/application/result-resource-retention.ts \
  packages/sdk/src/session/core/ports/result-resource-prerequisites.ts \
  packages/sdk/src/session/core/ports/result-resource-use.ts \
  packages/sdk/src/session/core/ports/result-resource-store.ts \
  packages/sdk/src/session/core/ports/result-resource-retention.ts \
  packages/sdk/src/session/core/index.ts

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/testing/session-operation-resource.ts \
  packages/sdk/src/session/public/preparation-receipts.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

第一条tsc是core exact zero-diagnostic gate，须exit0。第二条是topology test内`broadStrictDiagnosticMultiset`使用的唯一双root broad argv；第二个root确保不在testing composition依赖图内的`preparation-receipts.ts`也被覆盖。该命令须exit2且exact `{relative path, TS code}` multiset为：`operation-service.ts`=`TS2379×1 + TS2322×1 + TS2339×6`，`preparation-stage-proposal.ts`=`TS2322×5`，总数13；stderr与其他diagnostic为0。`session-core-boundary.test.ts`必须直接运行并冻结同一双root argv/multiset，且所有moved/changed source diagnostic为0。API baseline必须仍为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。

RC按以下可执行步骤运行，repo cwd、builder/consumer各timeout 180s、exit0：

```bash
PROLOGUE_WO022_RC_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/prologue-item04-022.XXXXXX")"
PROLOGUE_WO022_RC_OUTPUT="$(node scripts/build-sdk-rc.mjs --scratch "$PROLOGUE_WO022_RC_ROOT" --build-id item-04-result-resource-semantic-core)"
PROLOGUE_WO022_RC_LOCATOR="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).rcCandidateLocatorRef)' "$PROLOGUE_WO022_RC_OUTPUT")"
node scripts/test-clean-consumer.mjs \
  --candidate-root "$PROLOGUE_WO022_RC_ROOT" \
  --candidate-build-id item-04-result-resource-semantic-core \
  --candidate-locator-ref "$PROLOGUE_WO022_RC_LOCATOR"
node -e 'const fs=require("node:fs"); const p=process.argv[1]; fs.rmSync(p,{recursive:true}); try { fs.lstatSync(p); process.exit(1); } catch (e) { if (e?.code!=="ENOENT") throw e; }' "$PROLOGUE_WO022_RC_ROOT"
unset PROLOGUE_WO022_RC_ROOT PROLOGUE_WO022_RC_OUTPUT PROLOGUE_WO022_RC_LOCATOR
```

Builder JSON必须`status="verified"`；clean consumer保持21 public specifier resolution/declaration与implemented/unavailable投影不变，内部consumer scratch与external root清理后都验证`ENOENT`。该smoke只证明安装/声明兼容，不证明native ResultResource Store已经装配。

Definition of Done：focused、ITEM-04 full、ITEM-05 full、topology、core strict、broad exact13、architecture/API/docs/diff、RC与clean consumer通过；103 consumer换向；14旧source/specifier、reverse/Admin/Storage edge、production Operation raw txn第二翻译、testing local Operation codec/parser、duplicate owner、multi-node SCC为0；Memory shared generation/raw transaction与021全部行为回归；fixture/public/API不变；fresh A级review Blocker/P1=`0/0`。

## 8. 失败与恢复

若迁移需要改变021 current-control顺序/错误/safe context/list late visibility/under-filled cursor/bind guard/published replay，或改变manifest/control/schema/ref revision、canonical bytes、digest/preimage/literal hex、chunk/range/list/bind/lineage/cursor limit、staging/publish response-loss、CAS、key-first purge、lease/in-use/reconciliation/restart、Operation codec/revision/opened/error mapping、public/API/runtime capability、fixture expected，立即停止并回Contract review。不得用shim、dual path、scanner exemption、第二decoder/codec/write owner、native Store实现，或在本页两个existing codec named export之外扩大Operation repository迁移来恢复绿色。

## 9. 开工顺序

先冻结post-021 exact103 test consumers、14旧source exports/import graph、fixture bytes、topology45/45与broad exact26；先开放Operation repository现有canonical codec的两个named value并让Memory txn wrapper去掉local codec/parser；再迁Domain/classification并反转ExactRef；迁semantic Ports与private Clock alias；迁Application且原样保留021 helper；拆resource-use semantic DTO/Operation DI/adapter；迁Memory ResultResource testing并保留同raw txn/generation；更新全部consumer并删除旧source；最后运行分层门、RC与fresh review。accepted后由主Session同步状态并精确checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。ResultResource lifecycle、current-retention、prepared/prompt compiler、Application与semantic Ports已进入Session module-local core；14条旧flat source物理删除无shim，103个direct test consumer与全部production/testing consumer同刀换向。Kind/purpose共享一个descriptor-safe classifier owner并以canonical Domain union为类型真相；prepared/prompt ExactRef closed decode统一委托Kernel core；Store Port不再依赖Host Clock type。

Operation Application只消费自己拥有的`OperationDispatchUseFencePort`，production raw transaction翻译归`session/adapters/operation-resource-use.ts`；Operation repository继续拥有唯一canonical aggregate kind/codec，并把同一对象开放给adapter/testing复用。Memory session-operation的local codec/parser已删除；Memory ResultResource只使用同一raw transaction的`putPublishedHead/inspectOpen/preparePublishedPurge`，保持与Operation repository/readWindow共享generation、fault与原子关系。021的current-control、late list filter/cursor、bind guard、published replay、wire/digest/error/safe-context行为均未改变。

Focused `17 files / 1385 tests`、ITEM-04 full `102 files / 2612 tests`、ITEM-05 full `167 files / 903 tests`、topology `50/50`、core strict zero diagnostic、dual-root broad strict exact13、architecture=`ARCHITECTURE_VALID`、API baseline/candidate digest均为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`、docs与diff通过。RC builder=`verified`；clean-installed consumer 21个public specifier resolution/declaration与implemented execution均通过，内部与external scratch已清理并验证不存在。Fresh A级implementation review独立复跑topology `50/50`、敏感组合 `5 files / 1254 tests`、core strict、architecture/API/diff，最终Blocker/P1/P2=`0/0/0`。

本刀只使ResultResource internal Domain/Application/Port、Operation-use adapter与Memory testing slice达到功能可用；native encrypted ResultResource Store、package public surface与runtime/consumer maturity未升级。主链下一刀为Operation Application/repository inversion，随后接ModelCall typed composition。
