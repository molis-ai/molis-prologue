# WO-ITEM-04-017 Operation / Attempt aggregate module-local core

> 本 WO 是 R-D `Session/Operation/ResultResource` 整理的第一刀。它只收口 ITEM-04 已验收的 Operation/Attempt 纯状态机、稳定 ref/kind/state 与 usage settle binding，消除唯一多文件 SCC 和重复分类边界；不迁 Application、repository、Host/Storage、ResultResource、public facade，也不改变任何状态转换、wire、digest、错误或恢复语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-017` / `CTR-ITEM-04-113` |
| 设计修订 | `5` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh implementation review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-02-035`、`WO-ITEM-04-003/004/004-AQ/004-AR/004-AS/004-AT`均`done/accepted` |
| 后继 | Session lifecycle core → Operation Application/repository inversion → ResultResource core → ModelCall typed adapter/composition |
| 迁移分类 | `直接迁移 + 内聚合并`；复用现有生产代码、fixture与测试，vendor copy=`0` |
| 风险等级 | `A`：Operation/Attempt canonical aggregate、dispatch/terminal/reconcile与Composition ref consumer同时移动 |
| 完成等级 | Operation aggregate internal slice达到`功能可用`；Session module maturity不升级，不代表composed/public/consumer_proven |

## 1. 功能与目标

当前`session/domain/attempt.ts`、`operation.ts`、`transitions.ts`互相导入，形成Session目录唯一多节点SCC；三个文件共同拥有同一Operation/Attempt aggregate，却被历史微切片横向拆开。`attempt-state.ts`与`operation-kind.ts`又分别复制aggregate已有的state/kind union，`operation-ref.ts`复制Kernel已经接受的ExactRef grammar。Composition、Application与repository直接deep import这些flat路径，后续无法为Session建立单向module core，也会迫使ModelCall继续用duck typing绕过ITEM-04 owner。

本刀把总是共同变化的SCC合并为一个canonical aggregate，把两个纯分类器合并为一个classification文件；Operation ref保留ITEM-04稳定verdict shape，但内部只委托Kernel core唯一ExactRef decoder。Usage settle binding与settle command共享aggregate helper和变化边界，同并进入aggregate。旧七条source物理删除且不留shim，所有真实consumer同刀切换。

## 2. 必要背景与系统边界

```text
packages/sdk/src/session/
└── core/
    ├── domain/
    │   ├── operation-aggregate.ts
    │   ├── operation-classification.ts
    │   └── operation-ref.ts
    └── index.ts
```

只创建上述真实文件，不创建空`application/ports/adapters/testing`目录。

## 3. 架构位置与调用链

本刀结束后的调用方向：

```text
Composition / current Session Application / repository
→ session/core/index.ts
→ core/domain/operation-aggregate.ts
   → core/domain/operation-ref.ts
   → Kernel core ExactRef seam

remaining same-module flat Domain preparation proposal
→ core/domain/operation-aggregate.ts
```

Core不得依赖Session flat Application/Ports/Public/Testing/Composition、Host、Storage、Admin或foreign module。Composition、Application、Ports与foreign production只能经`session/core/index.ts`；仍在迁移中的同模块flat Domain必须direct import`session/core/domain/operation-aggregate.ts`，不得经会被架构门归类为Application的core index。Core domain内部可以direct import sibling core domain。当前flat Session Application/repository仍只是后继consumer，不因此被称为core。

## 4. 技术逻辑

### 3.1 Aggregate合并

`operation-aggregate.ts`原子合并原`attempt.ts`、`operation.ts`、`transitions.ts`和`usage-settle-binding.ts`的全部named value/type owner。只删除三者间循环import并调整声明顺序；函数体、closed keys、descriptor读取、copy/freeze、command union、transition次序、fingerprint、revision、terminal/unknown/reconcile规则逐字保持。不得把多份validator重新实现为新parser，不得增加Store、queue、cache、retry或第二状态。

合并时按下表处理顶层私有标识符冲突；除表内重命名/合并外，不得顺手改 helper 行为：

| 冲突 | 冻结处理 |
|---|---|
| 三份 `MAX_REVISION` | 相同字面与语义，合并为一个定义 |
| 两份 `invalidResult`、两份 `copyOperationRef` | 相同实现，分别合并为一个定义 |
| 两份 `errorResult` | 保留覆盖既有两处调用的较宽泛型签名，返回对象与分支次序不变 |
| 两份 `copyFingerprintArrayForDomain` | aggregate原public helper保留该名与max-64语义；usage-binding的private exact-length helper只重命名为`copyExactFingerprintArrayForUsageBinding`，函数体、校验顺序与返回值不变 |

合并后以下owner均exact一份：`AttemptRecordV1`、`OperationRecordV1`、`OperationAttemptCommandV1`、`OperationDomainResult`、`transitionOperation`、`createOperation`、`retryOperationAsNew`、attempt/operation snapshot projector、`compileUsageSettleBindingV1`及其helper。旧SCC从一组降为0组。

### 3.2 分类器收敛

`operation-classification.ts`合并`classifyOperationKindV1`与`classifyAttemptStateV1`。两个public-shaped verdict、closed-key/forbidden-key规则和稳定`OPERATION_INVALID`不变；分类结果的kind/state type必须是aggregate canonical alias：`type OperationKindV1 = OperationKind`、`type AttemptStateV1 = AttemptState`，不得保留第二份同形literal union。

### 3.3 Operation ref唯一grammar

`operation-ref.ts`继续提供accepted `validateOperationRef(input) → {status:"valid",ref}|{status:"invalid"}`，但删去本地ID/revision/descriptor parser，改为调用`kernel/core/index.ts`的`decodeExactRefV1(input,"operation")`并投影原verdict。Kernel是ExactRef grammar唯一owner；ITEM-04只拥有Operation-specific verdict。既有fixture的descriptor、UTF-8、negative-zero、revision上限与alias行为不得改变。每次调用必须fresh-project verdict：Kernel invalid映射为新的frozen `{status:"invalid"}`；Kernel ok映射为新的frozen `{status:"valid",ref:decoded.value}`；不得直接返回或alias Kernel result/verdict对象，连续invalid调用仍产生不同对象。

### 3.4 行为基线

保持以下事实不变：

- Operation/Attempt全部合法edge、terminal immutable与unknown-only reconcile；
- prepare/dispatch/receiving/settle/cancel/retry的revision、snapshot、error与command事实；
- usage receipt ref/digest等长绑定，空数组兼容，invalid在CAS前拒绝；
- response-loss、idempotency、lease/FIFO与每command最多一次CAS仍由现有Application/repository owner负责；
- Composition lifecycle只消费同一Operation ref verdict，不增加能力；
- ModelCall仍是回归consumer，不借本刀改duck seam或激活Runtime/public facade。

### 4.4 Exact修改范围

生产文件：

```text
packages/sdk/src/session/core/domain/operation-aggregate.ts       # 新建
packages/sdk/src/session/core/domain/operation-classification.ts  # 新建
packages/sdk/src/session/core/domain/operation-ref.ts              # 新建
packages/sdk/src/session/core/index.ts                             # 新建
packages/sdk/src/session/domain/attempt.ts                         # 删除
packages/sdk/src/session/domain/operation.ts                       # 删除
packages/sdk/src/session/domain/transitions.ts                     # 删除
packages/sdk/src/session/domain/operation-ref.ts                    # 删除
packages/sdk/src/session/domain/operation-kind.ts                   # 删除
packages/sdk/src/session/domain/attempt-state.ts                    # 删除
packages/sdk/src/session/domain/usage-settle-binding.ts             # 删除
packages/sdk/src/composition/core/runtime-lifecycle.ts
packages/sdk/src/composition/create-runtime.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/application/preparation-cancel-signal.ts
packages/sdk/src/session/application/recovery-classifier.ts
packages/sdk/src/session/domain/preparation-begin-proposal.ts
packages/sdk/src/session/domain/preparation-finalize-proposal.ts
packages/sdk/src/session/domain/preparation-stage-proposal.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/ports/recovery-status-source.ts
```

测试文件exact：

```text
packages/sdk/test/item-02/runtime-lifecycle.test.ts
packages/sdk/test/item-04/attempt-state.test.ts
packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts
packages/sdk/test/item-04/memory-parity.test.ts
packages/sdk/test/item-04/operation-kind.test.ts
packages/sdk/test/item-04/operation-ref.test.ts
packages/sdk/test/item-04/operation-service.test.ts
packages/sdk/test/item-04/operation-state.test.ts
packages/sdk/test/item-04/preparation-fail-copy.test.ts
packages/sdk/test/item-04/preparation-fail-transition.test.ts
packages/sdk/test/item-04/preparation-finalize-proposal.test.ts
packages/sdk/test/item-04/preparation-stage-proposal.test.ts
packages/sdk/test/item-04/preparation-fail-cas.test.ts
packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts
packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts
packages/sdk/test/item-04/session-domain.test.ts
packages/sdk/test/item-04/usage-settle-binding.test.ts
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts             # 新建
packages/sdk/test/fixtures/item-04/session-domain-source-conformance-v1.json
```

允许修改ITEM-04 current README/plan/contract/behavior、本WO与accepted后的roadmap。行为fixture全部只读；`session-domain-source-conformance-v1.json`只是source-topology locator，只允许更新旧/新source路径与import topology，不得改既有行为输入、expected verdict或case语义。不改public、package/export manifest、API baseline、Runtime capability、Host/Storage/Rust、Model/Function/Agent产品代码或历史accepted WO。

## 5. Contract

### CTR-ITEM-04-113

- **Surface：** source-internal explicit `session/core/index.ts` named exports；不进入新的package value surface；七条legacy source删除无shim。
- **输入 / 输出：** Operation/Attempt record、command、snapshot、classification、ref verdict、usage settle binding逐字段不变。
- **稳定错误：** `OPERATION_INVALID`及Domain result/status、retry/recovery不变；Kernel invalid只投影原invalid verdict，不暴露foreign error/context。
- **Mock / 消费方：** existing Operation Application/repository、Composition lifecycle、Recovery、Memory parity、ModelCall回归与全部accepted ITEM-04 literal behavior fixture；source-conformance fixture只更新路径/topology。
- **owner：** aggregate/state transition/classification各唯一；ExactRef grammar只归Kernel core；持久化、lease、CAS、journal与resource仍归原ITEM-04后继层。
- **版本：** topology revision`1`；operation/attempt schema、command preimage、public/API/runtime capability版本均不变。

## 6. 行为与边界

### BEH-ITEM-04-034

相同输入、aggregate、command、Clock值与schedule在重组前后必须产生逐字段相同的Domain result、record/snapshot、revision、terminal、usage binding和stable invalid verdict。代码移动不得新增I/O、时间采样、异步点、retry或状态。旧source/specifier/unresolved edge、重复kind/state union、本地ExactRef parser和多节点SCC全部为0。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  packages/sdk/test/item-04/operation-ref.test.ts \
  packages/sdk/test/item-04/operation-kind.test.ts \
  packages/sdk/test/item-04/attempt-state.test.ts \
  packages/sdk/test/item-04/operation-state.test.ts \
  packages/sdk/test/item-04/usage-settle-binding.test.ts \
  packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts \
  packages/sdk/test/item-04/preparation-fail-copy.test.ts \
  packages/sdk/test/item-04/preparation-fail-transition.test.ts \
  packages/sdk/test/item-04/preparation-fail-cas.test.ts \
  packages/sdk/test/item-04/preparation-finalize-proposal.test.ts \
  packages/sdk/test/item-04/preparation-stage-proposal.test.ts \
  packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts \
  packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts \
  packages/sdk/test/item-04/session-domain.test.ts \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-03/model-call-dispatch.test.ts \
  packages/sdk/test/item-02/runtime-lifecycle.test.ts \
  packages/sdk/test/governance/architecture.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/session/core/index.ts \
  packages/sdk/src/session/core/domain/operation-aggregate.ts \
  packages/sdk/src/session/core/domain/operation-classification.ts \
  packages/sdk/src/session/core/domain/operation-ref.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  packages/sdk/test/item-04/attempt-state.test.ts \
  packages/sdk/test/item-04/operation-kind.test.ts \
  packages/sdk/test/item-04/operation-ref.test.ts \
  packages/sdk/test/item-04/operation-state.test.ts \
  packages/sdk/test/item-04/usage-settle-binding.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Strict门只以新建/合并且承载语义的四个core owner和直接行为/拓扑测试为root，必须exit `0`。其余changed `.ts`只允许机械修改import specifier、source locator和因四源合并而失效的split-file source assertion；另精确允许`operation-service.test.ts`把原Attempt/Operation两个module mock合并为一个core-index mock，但spy、counter、调用次序、case input/expected不变；精确允许`session-domain.test.ts`增加core-domain扫描root/prefix与旧source absence，AST解析、forbidden rule、case input/expected不变。除此之外不得改函数体、type/DTO、case input/expected或behavior fixture；由scoped diff、focused/ITEM-04 full、topology gate与fresh implementation review共同验收。不得为追求一条predecessor已经失败的broad命令，把Operation Application、ResultResource、governance script typing或历史fixture债务扩进本WO。

Diagnostic-only broad current与predecessor使用以下exact zsh argv，均预期exit `2`，只用于比较而不是通过门：

```bash
BROAD_FLAGS=(--noEmit --pretty false --strict --noUncheckedIndexedAccess \
  --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax \
  --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames \
  --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest)

BROAD_CONSUMERS=(
  packages/sdk/src/session/application/operation-service.ts
  packages/sdk/src/session/application/preparation-cancel-signal.ts
  packages/sdk/src/session/application/recovery-classifier.ts
  packages/sdk/src/session/domain/preparation-begin-proposal.ts
  packages/sdk/src/session/domain/preparation-finalize-proposal.ts
  packages/sdk/src/session/domain/preparation-stage-proposal.ts
  packages/sdk/src/session/ports/operation-repository.ts
  packages/sdk/src/session/ports/recovery-status-source.ts
  packages/sdk/src/composition/core/runtime-lifecycle.ts
  packages/sdk/src/composition/create-runtime.ts
  packages/sdk/test/item-04/attempt-state.test.ts
  packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts
  packages/sdk/test/item-04/memory-parity.test.ts
  packages/sdk/test/item-04/operation-kind.test.ts
  packages/sdk/test/item-04/operation-ref.test.ts
  packages/sdk/test/item-04/operation-service.test.ts
  packages/sdk/test/item-04/operation-state.test.ts
  packages/sdk/test/item-04/preparation-fail-cas.test.ts
  packages/sdk/test/item-04/preparation-fail-copy.test.ts
  packages/sdk/test/item-04/preparation-fail-transition.test.ts
  packages/sdk/test/item-04/preparation-finalize-proposal.test.ts
  packages/sdk/test/item-04/preparation-stage-proposal.test.ts
  packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts
  packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts
  packages/sdk/test/item-04/session-domain.test.ts
  packages/sdk/test/item-04/usage-settle-binding.test.ts
  packages/sdk/test/item-03/model-call-dispatch.test.ts
  packages/sdk/test/item-02/runtime-lifecycle.test.ts
  packages/sdk/test/governance/architecture.test.ts
)

CURRENT_CORE=(
  packages/sdk/src/session/core/index.ts
  packages/sdk/src/session/core/domain/operation-aggregate.ts
  packages/sdk/src/session/core/domain/operation-classification.ts
  packages/sdk/src/session/core/domain/operation-ref.ts
  packages/sdk/test/item-04/session-core-boundary.test.ts
)
node node_modules/typescript/bin/tsc "${BROAD_FLAGS[@]}" "${CURRENT_CORE[@]}" "${BROAD_CONSUMERS[@]}"

# detached predecessor 4ee621dc... cwd；BROAD_FLAGS/BROAD_CONSUMERS相同
PREDECESSOR_CORE=(
  packages/sdk/src/session/domain/attempt.ts
  packages/sdk/src/session/domain/operation.ts
  packages/sdk/src/session/domain/transitions.ts
  packages/sdk/src/session/domain/operation-ref.ts
  packages/sdk/src/session/domain/operation-kind.ts
  packages/sdk/src/session/domain/attempt-state.ts
  packages/sdk/src/session/domain/usage-settle-binding.ts
)
node node_modules/typescript/bin/tsc "${BROAD_FLAGS[@]}" "${PREDECESSOR_CORE[@]}" "${BROAD_CONSUMERS[@]}"
```

两条均在各自repo cwd运行；baseline使用detached external worktree与共享只读`node_modules`，运行后删除worktree并确认scratch `ENOENT`。

两次diagnostic output按以下规则规范化：取每条首行的repo-relative path、TS code和下表message label；忽略line/column、绝对repo前缀与后续类型展开。为压缩表格，`session/...` exact展开为`packages/sdk/src/session/...`，`test/...` exact展开为`packages/sdk/test/...`；“同上”沿用上一行完整展开后的路径。Predecessor与current的冻结multiset均为exact 38条：

| path | TS code | normalized message | count |
|---|---:|---|---:|
| `session/application/operation-service.ts` | 2379 | optional `resourceRef` includes undefined | 1 |
| 同上 | 2322 | inspect receipt Promise not assignable | 1 |
| 同上 | 2339 | `kind` missing on stage-fact/builder-fact union | 2 |
| 同上 | 2339 | `ref` missing on stage-fact/builder-fact union | 1 |
| 同上 | 2339 | `receiptDigest` missing on stage-fact/builder-fact union | 1 |
| 同上 | 2339 | `invocationFingerprint` missing on stage-fact/builder-fact union | 1 |
| 同上 | 2339 | `providerEffect` missing on dispatch payload union | 1 |
| `session/application/resource-retention.ts` | 2379 | destroy input optional `signal` includes undefined | 2 |
| 同上 | 2379 | cleanup input optional `signal` includes undefined | 1 |
| 同上 | 2375 | set-retention optional `signal` includes undefined | 1 |
| 同上 | 2375 | purge optional `signal` includes undefined | 1 |
| 同上 | 2375 | GC cursor/signal optional mismatch | 1 |
| 同上 | 2379 | retention control operation optional `signal` includes undefined | 3 |
| 同上 | 2379 | GC candidate optional `signal` includes undefined | 1 |
| `session/domain/preparation-stage-proposal.ts` | 2322 | `function_bundle` ref union not narrowed | 1 |
| 同上 | 2322 | `contract_bundle` ref union not narrowed | 1 |
| 同上 | 2322 | `input_resource` ref union not narrowed | 1 |
| 同上 | 2322 | `model_resolution` ref union not narrowed | 1 |
| 同上 | 2322 | preparation stage result union not narrowed | 1 |
| `session/ports/resource-use.ts` | 7006 | parameter `command` implicit any | 2 |
| 同上 | 7006 | parameter `ref` implicit any | 1 |
| `test/governance/architecture.test.ts` | 7016 | check-architecture mjs declaration missing | 1 |
| 同上 | 18046 | caught `error` is unknown | 5 |
| 同上 | 2769 | Object.keys overload mismatch | 1 |
| 同上 | 7006 | parameter `finding` implicit any | 3 |
| `test/item-04/preparation-fail-copy.test.ts` | 1360 | historical Attempt literal lacks `usageReceiptDigests` | 1 |
| `test/item-04/preparation-fail-transition.test.ts` | 1360 | historical Attempt literal lacks `usageReceiptDigests` | 1 |

验收关系固定为`current multiset − predecessor multiset = ∅`，且四个new core owner在current broad output中diagnostic count=`0`。这条比较不创建runner、artifact、manifest或checksum；命令stdout与fresh review即可复核。该baseline scratch验证后已删除，不进入产品或checkpoint。

Topology gate只扫描active TypeScript/module resolution graph与明确列入allowlist的`session-domain-source-conformance-v1.json`，不得把历史Markdown路径或测试中的negative assertion当作production edge。它必须证明：旧七source/specifier/unresolved edge为0；aggregate/classification/ref/core index declaration各一个owner；Session core无Host/Storage/Admin/Application/Ports/Public/Testing/Composition/foreign反向边；foreign production不deep import core sublayer；Composition/Application/Ports consumer走explicit core index；仍在迁移中的same-module flat Domain consumer只可direct import`core/domain` owner且不得import core index；resolved production graph多节点SCC、重复OperationKind/AttemptState literal union、本地Operation ref parser为0；canonical type alias合法且不算重复union。至少提供旧static/export/import-equals/dynamic/require、第二owner/union/parser、core reverse edge、flat Domain→core index和unresolved mutant。`session-domain.test.ts`同时扫描flat `session/domain`与`session/core/domain`，并断言旧七source物理不存在。

RC build/clean consumer在repo cwd、每条timeout `180s`，使用同一canonical external root并冻结exact argv：`["node","scripts/build-sdk-rc.mjs","--scratch","<external root>","--build-id","item-04-operation-aggregate-core"]`，以及`["node","scripts/test-clean-consumer.mjs","--candidate-root","<same root>","--candidate-build-id","item-04-operation-aggregate-core","--candidate-locator-ref","<builder stdout literal>"]`。两条exit `0`；builder须`verified`，21 public specifier resolution/declaration通过，当前implemented/unavailable投影不变，canonical external root清理后`lstat=ENOENT`。Production composition smoke为既有runtime lifecycle ref consumer；它只证明迁移兼容，不证明Session facade已装配。

Definition of Done：focused与ITEM-04 full、新core scoped strict、architecture、API、docs、diff、RC clean consumer全绿；diagnostic-only broad current/predecessor均exact 38且`current − predecessor=∅`，四个new core ownerdiagnostic 0，不把foreign strict债务算作本刀通过；机械consumer diff除已冻结的mock合并与scanner root扩展外不改函数体/type/DTO/case expected，spy/counter/order与scanner forbidden semantics不变；behavior fixture bytes不变且source-conformance fixture只改path/topology；旧七source、唯一SCC、重复classification union与Operation ref parser清零；Operation aggregate internal slice达到`功能可用`，但Session module成熟度不升级；fresh scoped review Blocker/P1=`0/0`。

## 8. 失败与恢复

若合并需要改变command/record/snapshot shape、transition order、revision、digest、stable error、public/API/runtime capability、repository/CAS或behavior fixture bytes，立即停止并回到Contract review。不得靠旧路径shim、export-star、scanner exemption、second parser/state或改behavior fixture恢复绿色。Response-loss、unknown与reconcile仍由既有owner处理，本刀无新I/O或rollback。

## 9. 开工顺序

1. 先记录旧七source、importer、export与SCC baseline；新增topology mutants。
2. 合并aggregate与usage binding，建立classification/ref与explicit core index。
3. 同刀更新全部production/test consumer并删除旧source，无shim。
4. 跑focused、ITEM-04 full、strict、architecture/API/docs/diff与RC clean consumer。
5. Fresh scoped review清零Blocker/P1；主Session同步accepted状态、roadmap并精确checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。Operation/Attempt aggregate、transition、snapshot、usage settle binding、kind/state classification与Operation-specific ref verdict已进入`session/core`；旧七flat source物理删除且无shim。Composition/Application/Ports经explicit core index消费，三个仍在迁移中的same-module flat Domain preparation proposal直达core Domain owner，production architecture为0 finding。

Focused `20 files / 1248 tests`、ITEM-04 full `101 files / 2570 tests`、new topology `19/19`与new-core scoped strict通过；diagnostic-only broad predecessor/current均exact 38且四个new core ownerdiagnostic 0。API baseline/candidate digest一致，RC builder=`verified`，clean-installed consumer 21个public specifier resolution/declaration通过且implemented/unavailable投影不变，external root清理后`ENOENT`。Fresh implementation review确认旧53个named export完整、四源函数体只发生冻结的collision合并、behavior fixture/public/API/runtime truth无漂移，最终Blocker/P1/P2=`0/0/0`。
