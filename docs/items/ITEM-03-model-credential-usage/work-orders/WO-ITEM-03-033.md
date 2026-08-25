# WO-ITEM-03-033 Model input / call primitives consolidation

> 把已验收的 Model input、call option、ResultResource binding primitive 收入 module-local core；把已有但未装配的 availability 与 structured output 实现归入 extension；迁移 ExactRef seam 时修复两类已确认的 Contract 偏离。除此之外不改变行为、公开能力或成熟度。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-033` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 执行阻塞 | 无 |
| 验收状态 | `accepted`；fresh scoped A级实现终审 `Blocker/P1/P2=0/0/0` |
| 直接前置 | `WO-ITEM-03-032 done/accepted`；所迁 source 的行为来源 `WO-ITEM-03-009/009-D/010/010-A/B/C/D/E/F/G/I/J/K/014-A/024/028/030` 均已 accepted |
| 后继 | `WO-ITEM-03-034`；只有本 WO accepted 后才可由主 Session 解锁 |
| 迁移分类 | `最小 Contract conformance 纠偏 + 机械归位 + Kernel core 适配复用`；vendor copy=`0` |
| 风险等级 | `A`：ResultResource use binding、ExactRef错误映射、96份test consumer与跨 ITEM-05/Prompt 闭包；设计review已通过 |
| 完成等级 | `功能可用 / internal_implemented`；Runtime/public/package/extension成熟度均不变 |

验收结果：八条 primitive 已进入 module-local core，两条未装配实现已进入具名 extension，十条旧路径、兼容 shim、Admin ExactRef 依赖、core 反向依赖和漏迁 consumer 均为 0；malformed model/adapter ref 已按 accepted Contract 返回安全的 `MODEL_INPUT_INVALID`。ITEM-03/05 全量 `232 files / 1783 tests`、最终 topology/error focused `2 files / 69 tests`、strict typecheck、write-owner、architecture、API baseline、docs/diff、RC build 与 clean-installed 21-specifier consumer 全部通过；RC locator ref=`sha256:63ed1b3a8af81373a4a0e54f0f4afaed79c8420739ef19a4b217c8f6e7ca0942`。本验收不解冻 029，不提升 extension、Runtime 或 public capability；下一刀为 034。

## 1. 功能与目标

当前八个已验收 primitive 仍散落在 `model/domain|application|ports`。其中 input resolve 四件套被 ITEM-05 Function/Prompt 大量直接消费；call option 四件套持有 immutable option/tool/ref/digest 规则。它们属于 Model 最小生产 core，但仍运行时依赖 Admin ExactRef error adapter。另两条 source——availability classifier 与 structured-output service——已有真实实现和 focused test，却没有 production importer、composition registration、Runtime/public export，不能放进 core 后暗示已装配。

本刀原子完成四件事：八条 primitive 搬入 core；两条未装配能力搬入具名 extension；全部真实 production/test consumer 同切片换向并删除十条旧路径，无 shim；把 `preflightModelCallOptionsV1` 的 malformed `modelRef` 与 malformed `adapterRef` 从当前错误泄漏 `ADMIN_INPUT_INVALID` 纠正为 accepted `WO-ITEM-03-010-A` / `CTR-ITEM-03-016` 已冻结的 `MODEL_INPUT_INVALID`。最后一项是现存实现偏离 accepted Contract 的显式修复，不新增 Contract 或功能。除这两个 invalid-ref error code 外，输入输出、错误、canonical bytes、digest、调用顺序、I/O次数与 capability truth 逐字不变。

非目标：不实现或解冻 `WO-ITEM-03-029`；不补全 `WO-ITEM-03-011/014/017/019`；不新增 availability probe、structured output mode、ModelCall composition、Provider multipart、Runtime facade、package export、fixture或功能；不移动 network preparation/usage；除上述两类 invalid-ref conformance correction 外，不改变 public/Port Contract、状态机、wire/schema/digest/error/security/recovery或任何模块成熟度。

## 2. 必要背景与系统边界

审计基线为当前 TypeScript static import/export resolution，而非文件名猜测：十个目标 source 各自 SCC size=`1`，无隐藏循环。八个 core source 正好闭合两个稳定 aggregate，未漏必须共同变化的 source：

```text
input resolve:
  domain/{model-input-intent,resolved-model-input}
  application/resolve-model-input
  ports/result-resource-model-input

call options:
  domain/{frozen-model-tools,model-call,reasoning-effort,timeouts}
```

`network-request-digest.ts`、`prepared-attempt-execute-intent-bound.ts`、`prepared-attempt-model-call.ts`只是 timeouts 的 production incoming consumers；它们属于后继 network/prepared-attempt闭包，本刀只改 import。其他 flat network/usage source既不与上述aggregate成环，也不总是共同变化，禁止机会式搬迁。

Consumer closure exact为：目标间3条production internal edge；上述3条额外production incoming edge；96个static-import test consumers（ITEM-03九份、ITEM-05 `run-function`一份、prepared-attempt 75份、Prompt 11份）；另有 ITEM-04 `session-core-boundary.test.ts` 两处旧路径source oracle。Package entry、API Report、Runtime/composition/public source均不导入这十条旧路径。availability与structured output各只有自身focused test，无production importer；搬入含真实source的extension目录，不建index/barrel/registration/空目录，也不从`model/core/index.ts`投影。

## 3. 架构位置与调用链

```text
packages/sdk/src/model/
├── core/
│   ├── domain/{frozen-model-tools,model-call,model-input-intent,
│   │           resolved-model-input,reasoning-effort,timeouts}.ts
│   ├── application/resolve-model-input.ts
│   ├── ports/result-resource-model-input.ts
│   └── index.ts
└── extensions/
    ├── availability/domain/availability.ts
    └── structured-output/application/structured-output-service.ts
```

允许依赖仅为：core Domain → same-core Domain + Kernel core/identity/model-input/sha256；core Application → same-core Domain/Port + Kernel stable types；core Port → Kernel `ExactRef` type。**core 内部 aggregate 的三条依赖必须保持 direct relative source import，不得经 `model/core/index.ts` 自引用形成 barrel cycle/SCC。三个尚未归位、仍被架构门分类为Model Domain的timeout consumer，也必须暂时direct import同模块`model/core/domain/timeouts.ts`；Domain不得经被分类为Application surface的`model/core/index.ts`。** 该临时同模块Domain→Domain边由后继034随consumer归位清除，不是跨模块Application deep import或兼容壳。extension可以依赖Kernel core或Model core，core不得反向依赖extension。测试可按既有治理规则direct import目标source；extension focused tests direct import其实现，但不存在production attachment。

`model/core/index.ts`必须用named exports投影六个Domain source现有全部exported types/values，以及`createModelInputService`、`ResultResourceUseBinding`、`ResultResourceUseBindingPort`；不得`export *`，不得导出availability或structured output。导出集合只换内部可达路径，不进入`packages/sdk/src/model.ts`或package API。

## 4. 技术逻辑

### 4.1 ExactRef适配与最小 Contract 纠偏

`WO-ITEM-02-035`已冻结`kernel/core/index.ts`为唯一ExactRef value grammar/canonical bytes owner。四条当前仍依赖`kernel/admin/exact-ref.ts`的目标source（frozen tools、model-call options、resolved input、structured-output extension）必须直接消费：

```ts
decodeExactRefV1(input, expectedKind)
encodeCanonicalExactRefV1(input, expectedKind)
```

当前 `model-call.ts` 直接调用 Admin `validateExactRef`，所以 malformed `modelRef` 与 malformed `adapterRef` 会泄漏 `ADMIN_INPUT_INVALID`；这与 accepted `WO-ITEM-03-010-A` / `CTR-ITEM-03-016` 对 malformed input 冻结的 `MODEL_INPUT_INVALID` 不一致。本 WO 只允许借 ExactRef owner 迁移把这两个触点纠正为 `MODEL_INPUT_INVALID(never,fix_input)`，由既有 `createModelCallOptionError` 重建 frozen safe error；不得保留或包装 Admin error、cause/context/message/stack。

其他三个 ExactRef consumer 的 `decode.invalid` 仍在原触点映射既有本地`MODEL_INPUT_INVALID`；全部 `encode.invalid` 同样走各source既有本地invalid/error factory。不得泄漏Kernel result、抛`ADMIN_INPUT_INVALID`、新增通用wrapper、复制regex/parser/preimage、使用`.bytes`前不检查`status`，或改变fresh copy/freeze。合法ref的canonical bytes必须逐字等于迁移前；除上述两类已确认偏离外，所有错误、stale/unavailable/reconciliation优先级与行为逐字不变。

本刀无新状态或I/O：重复、并发、crash/restart、CAS、lease、rollback与reconciliation算法均N/A；已有`bindForUse`一次调用、metadata-only/body-read=0、option/tool digest、timeout边界与structured-output read→validate顺序必须由原测试证明不变。失败时不保留半迁移、双decoder或旧路径shim。

### 4.2 修改范围

Production/source allowlist：

```text
packages/sdk/src/model/domain/{frozen-model-tools,model-call,model-input-intent,
  resolved-model-input,reasoning-effort,timeouts,availability}.ts                 # 删除
packages/sdk/src/model/application/{resolve-model-input,structured-output-service}.ts # 删除
packages/sdk/src/model/ports/result-resource-model-input.ts                        # 删除
packages/sdk/src/model/core/domain/{frozen-model-tools,model-call,model-input-intent,
  resolved-model-input,reasoning-effort,timeouts}.ts                               # 新路径
packages/sdk/src/model/core/application/resolve-model-input.ts                     # 新路径
packages/sdk/src/model/core/ports/result-resource-model-input.ts                   # 新路径
packages/sdk/src/model/extensions/availability/domain/availability.ts              # 新路径
packages/sdk/src/model/extensions/structured-output/application/structured-output-service.ts # 新路径
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/domain/{network-request-digest,prepared-attempt-execute-intent-bound,
  prepared-attempt-model-call}.ts                                                  # import only
```

Test allowlist：

```text
packages/sdk/test/item-03/{availability-classify,frozen-model-tools,model-call-options,
  model-call-timeouts,model-input-intent,multipart-input,
  prepared-attempt-execute-intent-bound,reasoning-effort,structured-output}.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts                             # source oracle only
packages/sdk/test/item-05/run-function.test.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-*.test.ts           # 只改75个pre-audit direct consumers
packages/sdk/test/item-05/run-product-function-prompt-*.test.ts                     # 只改11个pre-audit direct consumers
packages/sdk/test/item-03/model-core-boundary.test.ts                               # topology + mutants
```

Docs allowlist仅为ITEM-03 `README.md/plan.md/contract.md/behavior.md`与本WO。禁止修改roadmap、GOAL、requirements、architecture、fixture、package/entry/API baseline、Runtime/composition/public、Provider/Host/Session/Function production、Store/Clock/Rust及029。glob不得授权修改不含旧specifier/source oracle的测试正文；除 `model-call-options.test.ts` 必须新增 malformed `modelRef` 与 malformed `adapterRef` 两类黑盒回归及 `ADMIN_INPUT_INVALID` non-leak断言外，测试只可改import、mock specifier、source URL/path与新增topology/mutant断言，不改既有case/expected literal。

## 5. Contract

### CTR-ITEM-03-088

- **Surface：** source-internal `model/core/index.ts` named投影六个Domain source的既有exported types/values、`createModelInputService`、`ResultResourceUseBinding`与`ResultResourceUseBindingPort`。availability与structured-output只保留extension direct source；无新package/public/Runtime export。
- **输入 / 输出：** `preflightModelCallOptionsV1`、`projectFrozenModelToolsForCallV1`、model intent compile/parse、resolved input service、reasoning/timeout classifiers与ResultResource use binding的参数、返回、schema/ref/digest逐字段保持现有CTR-ITEM-03-004/016/019/020/021/062；extension两surface保持CTR-ITEM-03-018/070/071。只允许内部module specifier变化；现实现偏离Contract的两类invalid-ref错误按下一项纠正。
- **稳定错误：** malformed `modelRef` 与 malformed `adapterRef` 必须由当前错误的`ADMIN_INPUT_INVALID`纠正为accepted `MODEL_INPUT_INVALID(never,fix_input)`，且error enumerable own-data仍为Model既有safe shape、无Admin/Kernel error或cause泄漏。除此之外，既有`MODEL_INPUT_INVALID|MODEL_INPUT_RESOURCE_*|MODEL_OPTION_UNSUPPORTED|MODEL_TOOL_*|RECONCILIATION_REQUIRED`的retry/recovery、throw/result形与优先级不变；其他Kernel ExactRef `invalid`只能映射source既有本地错误。
- **Mock / 消费方：** consumer closure全部原子换向，但按边界分别处理：目标间三条core-internal edge保持direct relative source import；三个仍属Model Domain的timeout consumer direct import同模块`model/core/domain/timeouts.ts`，直到034随consumer归位；96个static-import test consumers按testing规则direct import各自目标source；ITEM-04 source oracle的两处literal更新为新路径。`model-call-options.test.ts`新增两类invalid-ref黑盒回归与Admin error non-leak断言。scripted ResultResource/structured-output dependencies只继续证明现有行为，不获得真实Host/Storage/dispatch安全声明。
- **版本：** schema、Port、wire、codec、canonical ref bytes、message/options/tools/digest preimage与既有fixture版本全部不变；新增两条Contract conformance回归；topology revision=`2`。除两类accepted error correction外，任一字段、bytes、错误、public/API或maturity变化都必须另做Contract review。

## 6. 行为与边界

同一合法/非法input、相同dependency结果与相同调用schedule在迁移前后必须产生逐字段相同result、error、digest、canonical bytes与call count，唯一例外是 malformed `modelRef` / `adapterRef` 按 accepted Contract 从 `ADMIN_INPUT_INVALID`纠正为`MODEL_INPUT_INVALID`。两类都须黑盒断言 exact code/retry/recovery、Model safe error shape及Admin error non-leak。无resource时`bindForUse=0`，有resource时仍恰好一次且正文/path读取为0；structured output仍先`readBounded`再`validate`；option/tool/timeout与availability pure classifier保持确定性。旧路径删除、consumer换向或Kernel result投影任一步未完成都不得验收。

本切片不写Store/Host/Operation/Usage状态，不执行network，不增加Clock/random/cache，因此持久化、CAS、idempotency ledger、crash/restart recovery、stateful concurrency与rollback均`N/A`；重复或并发调用只继承原pure/service behavior。安全边界仍是metadata-only ResultResource、无正文/error泄漏、无Admin error越界、无extension反向注入core。扩展未装配时稳定不可达，不能用测试direct import推导Runtime available。

## 7. 验收

`model-call-options.test.ts`在既有fixture之外新增且只新增以下两行黑盒回归；两行均从同一合法baseline替换单一ref字段，其他字段不变：

| case | 替换值 | exact oracle |
|---|---|---|
| malformed model ref | `modelRef={kind:"model",id:"model:invalid",revision:0}` | throw frozen Model error；`Object.keys(error)=["name","code","retry","recovery"]`；`name="ModelDomainError"`、`code/message="MODEL_INPUT_INVALID"`、`retry="never"`、`recovery="fix_input"`；无own `cause/context/ref`；序列化结果不含`ADMIN_INPUT_INVALID` |
| malformed adapter ref | `adapterRef={kind:"provider-adapter",id:"provider-adapter:invalid",revision:0}` | 与上一行同一exact oracle |

这两行不得进入或修改 `FX-ITEM-03-016` literal case集；它们是accepted Contract的独立黑盒conformance回归，不是fixture/version扩张。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03/availability-classify.test.ts \
  packages/sdk/test/item-03/frozen-model-tools.test.ts \
  packages/sdk/test/item-03/model-call-options.test.ts \
  packages/sdk/test/item-03/model-call-timeouts.test.ts \
  packages/sdk/test/item-03/model-input-intent.test.ts \
  packages/sdk/test/item-03/multipart-input.test.ts \
  packages/sdk/test/item-03/prepared-attempt-execute-intent-bound.test.ts \
  packages/sdk/test/item-03/reasoning-effort.test.ts \
  packages/sdk/test/item-03/structured-output.test.ts \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-05/run-function.test.ts \
  packages/sdk/test/item-05/run-product-function-prepared-attempt-*.test.ts \
  packages/sdk/test/item-05/run-product-function-prompt-*.test.ts \
  --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 packages/sdk/test/item-05 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false \
  --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext \
  --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames \
  --resolveJsonModule --skipLibCheck false --types node,vitest \
  packages/sdk/src/model/core/domain/{frozen-model-tools,model-call,model-input-intent,resolved-model-input,reasoning-effort,timeouts}.ts \
  packages/sdk/src/model/core/application/resolve-model-input.ts \
  packages/sdk/src/model/core/ports/result-resource-model-input.ts \
  packages/sdk/src/model/extensions/availability/domain/availability.ts \
  packages/sdk/src/model/extensions/structured-output/application/structured-output-service.ts \
  packages/sdk/src/model/core/index.ts
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-write-owners.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh canonical repository-external root>' --build-id item-03-033-model-primitives
node scripts/test-clean-consumer.mjs --candidate-root '<same external root>' --candidate-build-id item-03-033-model-primitives --candidate-locator-ref '<builder stdout rcCandidateLocatorRef literal>'
```

Topology gate必须用TypeScript AST+module resolution证明：十条旧file/specifier/shim/unresolved import为0；96个static-import test consumer与两处ITEM-04 source oracle全换向；八个core source从core index exact named投影；三条core-internal aggregate edge只用direct relative source且core source自引`core/index.ts`为0；三个legacy Model Domain timeout consumer只direct import`model/core/domain/timeouts.ts`且经`core/index.ts`为0；core resolved dependency只落在Model core与Kernel allow set；core→extension/adapter/public/testing/composition/Admin/Host/Storage为0；extension→core允许而反向为0；availability/structured output production importer、Runtime/public export/registration仍为0；十个目标均不进入多节点SCC。Mutants至少覆盖旧shim、旧dynamic/import-equals/require specifier、core内部经index自引、legacy Domain consumer经core index、legacy Domain consumer越层到其他core子层、core反向import extension、extension从core index导出、漏掉一个ITEM-05/Prompt consumer、Admin ExactRef复入、Kernel result未判status、第二ExactRef decoder/wrapper、任一invalid ref仍泄漏`ADMIN_INPUT_INVALID`或映射非`MODEL_INPUT_INVALID`，且每个mutant必须使gate或行为测试失败。

Definition of Done：focused consumer closure、ITEM-03/05回归、exact strict tsc、write-owner（当前预期N/A但命令必须无新增owner）、architecture、API、docs/diff、RC build与clean-installed consumer全绿；旧路径、shim、Admin ExactRef边、core内部index自引、legacy Domain→core index、core反向边、漏迁consumer、production extension attachment均为0；两个malformed ref均exact `MODEL_INPUT_INVALID`且Admin error non-leak，既有fixture bytes/case/其余错误/调用次数不变；fresh A级review Blocker/P1=`0/0`。本WO accepted只完成内部topology与既有Contract conformance，不解冻029、不升级任何capability；034仍由主Session串行解锁。

## 8. 失败与恢复

若实现需要改变任何exported type/value签名、Port字段、除两类accepted invalid-ref correction外的stable error、digest/wire/fixture、runtime availability，或需要搬入network/usage/029代码，立即停止并回设计。测试失败只允许修复路径、Kernel result投影、两类Contract conformance或本WO topology；不得以shim、barrel、scanner exemption、fixture修改、catch-all、第二decoder或扩大allowlist恢复绿色。

迁移中断或回滚必须恢复整组十条source与全部consumer到同一旧基线，不能留下新旧双路径、partial core index或extension registration。无durable写入，故数据恢复`N/A`；唯一恢复风险是source tree半迁移，由old-path/unresolved-import/topology门直接阻止验收。

## 9. 开工顺序

1. 先冻结API baseline、consumer/SCC graph与focused结果，并为两类invalid ref增加预期`MODEL_INPUT_INVALID`的黑盒回归；2. 建新core/extension路径，core内部及三个legacy Model Domain timeout consumer都按Domain→Domain direct relative source接线；3. 逐类换向96个test consumer和ITEM-04 source oracle；4. 删除十条旧路径并补topology/error mutants；5. 跑focused→ITEM-03/05→strict/static→RC/clean consumer；6. fresh A级review；7. 主Session验收后才同步accepted状态、roadmap与checkpoint。
