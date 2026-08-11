# WO-ITEM-35-008 技术任务书

> 本文件是这个 Work Order 的唯一开工入口。Public facade placement、DTO 闭包与 ITEM-01 export/API owner cut 尚未完成，当前只能冻结 public composition 设计，不能开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-35` / `ACT-ITEM-35-008` |
| 主题 | `@prologue/sdk/scenario-pack` public surface、Runtime composition 与 packed consumer |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1`（`SCEN-05` P0 security gate） |

## 当前结论

当前 `@prologue/sdk` 的 export truth、API report与packed-consumer matrix没有 `scenario-pack`；`packages/sdk/src/scenario-pack/**` 也不存在。Item Contract 虽给出目标 subpath与`runtime.scenarioPacks`，但完整 public DTO、root facade增量、testing export、module install option、capability truth和semver影响尚未冻结。ITEM-35不能越权修改ITEM-01拥有的package export、generated entrypoint或API baseline。

**解除阻塞的精确条件：** WO-001～007完成；ITEM-35 Contract去除所有public placement候选语义并冻结唯一的 facade/types/testing surface、module absent / empty / installed三态、composition input与版本；ITEM-01接受`@prologue/sdk/scenario-pack`以及`runtime.scenarioPacks`的additive cut，冻结package/export/API report/clean-consumer变更allowlist与preimage。随后本WO只实现ITEM-35-owned public/composition文件和测试，ITEM-01在独立WO中完成其owner文件。

## 1. 功能与目标

交付场景包唯一公开入口与最薄Runtime装配，让App只通过`@prologue/sdk`和`@prologue/sdk/scenario-pack`完成：

- 构造/注入Scenario Pack module；
- 调用`inspect`、`prepareInstall`、lifecycle、`get/list/explain`；
- 选择pack resolution后启动已有Agent / Plan链；
- 在测试中使用与production同Contract的TestKit；
- 从发布tarball的clean consumer复现相同行为，无deep import或workspace依赖。

Public layer只做DTO导出、dependency injection、capability availability与application service委托。它不读取store/Host，不实现schema、state machine、Policy、TaskBoard、Agent loop或foreign registry mutation。

## 2. 必要背景与系统边界

### 2.1 当前 source / consumer audit

| 路径 / surface | 当前事实 | 本任务裁决 |
|---|---|---|
| `packages/sdk/src/scenario-pack/**` | 不存在 | ITEM-35 public/composition source未冻结 |
| `packages/sdk/package.json` / entrypoint truth | 当前无scenario-pack | 归ITEM-01 owner cut，本WO deny |
| API report / compatibility baseline | 当前无Scenario Pack types | additive version与baseline归ITEM-01 |
| governance API/package/reproducible tests | 已存在，覆盖current export/package truth | owner cut后必须整组通过 |
| clean packed consumer scenario row | 当前无ITEM-35 row | exactfixture与runner接入待ITEM-01接受 |
| WO-001～007 | 全部`incomplete / blocked` | facade不能包装不存在的application contract |

### 2.2 Public边界

- Consumer只允许`@prologue/sdk`与明确公开的`@prologue/sdk/scenario-pack`；任何`src/`、`domain/`、`application/`、repository或adapter deep import均失败。
- Public types必须是封闭、bounded、readonly DTO；不得暴露repository、transaction、delegate port、Host authority、raw manifest bytes、secret、path或foreign raw frame。
- Root facade目标唯一为`runtime.scenarioPacks`；不能同时保留第二个alias或“等价composition”而让consumer猜接口。
- Subpath importable不代表module已装配。未装配调用返回typed`CAPABILITY_UNAVAILABLE`；module已装配但没有pack时仅`list`返回empty page。
- Composition只能接收owner构造的窄dependencies；App不得传rawstore/registrymap或任意handler。
- Scenario pack defaults只影响新resolution；已冻结Run继续绑定exact receipt。Facade不能解析latest或静默切换。
- Hard-boundary检查只能由production application path执行；public option不提供disable/bypass/test-only开关。

## 3. 架构位置与调用链

```text
App / clean packed consumer
  → import { createRuntime } from "@prologue/sdk"
  → import scenario-pack public DTO / module factory from "@prologue/sdk/scenario-pack"
  → createRuntime({ modules: { scenarioPack: owner-built module } })
  → runtime.scenarioPacks.<use-case>()
       → ITEM-35 application service
       → ITEM-35 pack store + owner application ports
       → receipt / safe projection
  → exact pack resolution receipt
  → existing Agent Start / Plan / TaskBoard path
```

Test consumer:

```text
createScenarioPackTestKit(closed rows)
  → same public DTO / facade contract
  → scripted ports + production reducers
  → simulated safe receipt（不声称真实Host）
```

### 3.1 owner与hand-off

| 责任 | 唯一owner | 本WO边界 |
|---|---|---|
| Public scenario DTO/facade/module factory | ITEM-35 / 本WO | 只导出与委托，不实现application逻辑 |
| Root Runtime composition contract | ITEM-01 | 本WO提交窄module shape，不改root owner文件 |
| Package exports / generated entrypoint / API report | ITEM-01 | 独立owner cut；本WO只验证结果 |
| Runtime use-cases | WO-001～005 | 直接委托，不复制算法 |
| Official pack bytes | WO-006 | 作为普通public input/reference |
| TestKit | WO-007 | public testing导出需ITEM-01接受，不fork |
| Real consumers | App adapter、packed clean consumer、SDK contract tests | 不得deep import或依赖workspace source |

## 4. 技术逻辑

### 4.1 Public surface freeze

Ready revision必须逐symbol冻结以下唯一surface；当前名称是目标，不是实现授权：

```ts
interface ScenarioPackModuleV1 {
  readonly apiVersion: 1;
  createFacade(scope: Readonly<ScenarioPackRuntimeScopeV1>): ScenarioPackFacade;
}

interface ScenarioPackRuntimeScopeV1 {
  readonly appRef: string;
  readonly ownerRef: string;
}

interface ScenarioPackRuntimeExtensionV1 {
  readonly scenarioPacks: ScenarioPackFacade;
}
```

`ScenarioPackFacade`方法来自Item Contract §3；所有input/output/error DTO必须由WO-001～005闭合后显式列入public export。`ScenarioPackModuleV1`不能接`Record<string, unknown>`、callback、repository或Host。Scope identity最终必须改用owner已冻结的exact public ref，而非候选`string`。

TestKit若作为public testing symbol，只能从同一scenario subpath的明确testing export导出；是否采用单subpath named export或额外`/testing`由ITEM-01一次性冻结，不能双发。

### 4.2 Composition顺序与三态

1. `createRuntime`验证module API version与dependency closure；缺失required owner dependency时在dispatch前返回typed unavailable，不创建半个facade。
2. Module装配成功后创建owner-scoped facade；facade不缓存latest pack或foreign registry对象。
3. 每次调用先验证bounded public input和runtime scope，再委托exact application use-case。
4. `list`的empty page仅表示已装module的当前authorized scope无pack；不能表示module absent或query failure。
5. Lifecycle receipt完成后，App通过既有Agent Start/Plan API消费exact resolution；public facade不直接启动Agent或写TaskBoard。
6. Dispose / restart只释放composition handles；durable truth来自owner store。新Runtime重建facade后读取同一committed snapshot，不依赖module cache。

### 4.3 Packed clean consumer

Consumer必须在fresh temp directory中仅安装构建产物及声明依赖，不读取workspace source。Closed scenario至少包括：

- root + scenario subpath静态import；所有public symbols存在且无deep path；
- module absent调用→`CAPABILITY_UNAVAILABLE`；
- module installed + zero packs→empty page；
- TestKit或owner-approved in-memory adapter驱动一条inspect / list / explain路径；
- 一条full Fleet/Plan public DTO compile path，证明SCEN-07/08可达；
- ESM Node consumer与declaration compile；无CJS fallback、custom loader、dynamic eval或网络；
- tarball contents与package exports精确一致，workspace删除后仍通过。

Clean consumer不能用TestKit结果替代真实Host smoke；它只证明packaging、types、facade wiring与declared simulated behavior。

### 4.4 Compatibility与zero drift

- 新subpath、root readonly member和optionalmodule option目标均为additive minor；exact semver由ITEM-01 frozen API policy裁决。
- API report必须逐symbol显示Scenario Pack public DTO，不暴露internal ports/store/reducer。
- Existing 21 public surfaces的API report/package bytes必须zero drift，除ITEM-01 owner明确接受的additive rows外不变。
- Source与declaration export图都不能产生跨Item反向依赖、deep import、untracked runtime file或package未声明依赖。

## 5. Contract

### 5.1 目标合同

实现必须满足`CTR-ITEM-35-008`、`BEH-ITEM-35-001`与`BEH-ITEM-35-015`，并完整投影`CTR-ITEM-35-001`～`007`的public-safe部分。Public error不新增第二套Scenario错误；composition only error必须使用ITEM-01已冻结的`CAPABILITY_UNAVAILABLE`/module-version error。Application成功/失败/unknown receipt不得被facade改写。

Mock、port、consumer、version六要素冻结如下：Mock来自WO-007且不夸大Host；port只在composition内部；consumer是App/clean tarball；version为public subpath+facade+module API三层显式版本；任何break需major review。

### 5.2 候选write allowlist（当前不授权）

当前allowlist为**空集**。解除blocker并记录exact preimage后，本WO候选只包含ITEM-35-owned文件：

```text
packages/sdk/src/scenario-pack/public/types.ts
packages/sdk/src/scenario-pack/public/facade.ts
packages/sdk/src/scenario-pack/composition.ts
packages/sdk/src/scenario-pack/index.ts
packages/sdk/test/item-35/public-composition.test.ts
packages/sdk/test/fixtures/item-35/public-consumer-v1.ts
```

不存在的文件preimage记为`ABSENT`；若ready前出现，必须复读并记录SHA-256/owner，不能覆盖。ITEM-01 owner cut拥有的文件必须在其独立WO列allowlist，本WO不能合并授权。

### 5.3 denylist

- `packages/sdk/package.json`、root facade/entrypoint、generated exports、API report/baseline、clean-consumer runner与ITEM-01 fixtures；
- WO-001～007 production/testing files（本WO只消费）；
- 其他Item的source/tests/fixtures/docs、product docs、roadmap；
- repository/store implementation、Host/Policy/Approval/Effect、Agent loop、TaskBoard、foreign registry；
- package manager config、lockfile、`node_modules`、custom loader与build-system workaround。

## 6. 行为与边界

| 类别 | 场景 | 必须行为 |
|---|---|---|
| 正向 | module装配+authorized scope+pack | public facade逐字节投影application receipt，不旁路owner |
| 未装配 | subpath可import但module absent | 首次facade访问/调用typed`CAPABILITY_UNAVAILABLE`；不返回empty success |
| 空状态 | module installed、zero packs | `list`返回boundedempty page；`get/explain`仍not found |
| 负向 | deep import、rawrepo/handler、unknownfield、wrong module version | compile/build/validation fail closed；application call为0 |
| 边界 | public strings/arrays/page/receipt at max / `+1` | max通过；`+1`按owner error拒绝，无unbounded projection |
| 恢复 | dispose/crash/restart after committed receipt | freshRuntime读取durabletruth；不依赖old facade/cache，不late replay |
| 并发 | twofacades same owner/revision/key | owner CAS/idempotency决定；facade不加last-writer-wins cache |
| 安全 | error/receipt含secret/path/body/stack canary | public/tarball consumer输出命中0；只safe ref/digest/count |
| compatibility | old consumer不使用module；new packed consumer使用subpath | old API zero drift；new import与types在fresh install通过 |
| cleanup | failed composition/consumer | temp/process/handle清理失败使测试失败，不吞absence proof |

## 7. 验收

### 7.1 验收矩阵

- `CASE-001`：root/subpath静态import、exact public symbol set、no deep import。
- `CASE-002`：module absent / installed empty / installed with pack三态。
- `CASE-003`：所有public facade methods委托exact use-case，success/failure/unknown不改写。
- `CASE-004`：Fleet + per-role Skills + Plan DTO从public consumer可表达且strict compile。
- `CASE-005`：wrong version/missing dependency/unknown field/max/`+1` fail closed。
- `CASE-006`：twofacades CAS/idempotency、dispose/restart、frozen Run no drift。
- `CASE-007`：secret/path/body/stack redaction与cleanup / absence proof。
- `CASE-008`：API report additive-only、architecture text/JSON、package integrity、reproducible build、fresh packed consumer。

### 7.2 当前可运行的设计校验

```sh
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

### 7.3 解锁后必跑的直接 argv

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/public-composition.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --types node,vitest --skipLibCheck false packages/sdk/src/scenario-pack/public/types.ts packages/sdk/src/scenario-pack/public/facade.ts packages/sdk/src/scenario-pack/composition.ts packages/sdk/src/scenario-pack/index.ts packages/sdk/test/item-35/public-composition.test.ts packages/sdk/test/fixtures/item-35/public-consumer-v1.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/api-report.test.ts packages/sdk/test/governance/entrypoint-generation.test.ts packages/sdk/test/governance/package-integrity.test.ts packages/sdk/test/governance/reproducible-build.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
node scripts/check-docs.mjs
```

ITEM-01 owner cut必须另行提供其API report generate/verify/compat与fresh packed-consumer exact argv；本WO不能猜一个当前不存在的runner。Ready revision把owner命令、preimage、expected additive rows、tarball identity与clean-consumer fixture exact bytes写回此处。

### 7.4 Definition of Done

- [ ] WO-001～007完成；public DTO/facade/testing/module三态与versions exact冻结。
- [ ] ITEM-35候选allowlist与ITEM-01 owner-cut allowlist完全分离，各自有preimage与review。
- [ ] root/subpath consumer无deep import；module absent / empty / installed三态及全facade委托通过。
- [ ] strict TS、focused/full Item、API、entrypoint、architecture text/JSON、package、reproducible与fresh tarball consumer全部通过。
- [ ] Existing public surfaces zero drift；只有owner接受的additiveScenario Pack rows变化。
- [ ] README/roadmap状态仅在两个owner WO都完成后更新；本WO不越权宣称public已发布。

## 8. 失败与恢复

- WO-001～007或ITEM-01 owner cut未完成：保持blocked，不创建unexported“临时public”surface。
- Composition依赖缺失必须在dispatch前typed fail；不得创建可调用但会在中途NPE的half facade。
- Application dispatch后的unknown outcome由WO-004 reconcile；facade不得fallback、自动重放或另造public success/error。
- Package/API gate失败时保留owner候选diff并报告exact finding；不得改governance rule、allowlist或deep-import绕过。
- Clean consumer cleanup、workspace-absence proof或tarball identity失败必须阻断接受；不能在`finally`吞错。
- 若public DTO必须暴露repository/Host/secret/rawframe才能工作，说明applicationContract未闭合，返回WO-001～005修设计。

## 9. 开工顺序

1. WO-001～007完成，并交付current source/Contract revisions与通过的直接命令。
2. ITEM-35冻结唯一public surface；ITEM-01冻结export/API/package/consumer additive cut与semantic version。
3. 分别记录两个owner scope的exact preimage/allowlist/denylist；本WO改为`ready / ready`后才能实现。
4. 先写public delegation/three-state/strict consumer oracles，再实现最薄types/facade/composition/index；不碰ITEM-01文件。
5. ITEM-01在独立WO完成owner cut；运行§7与其directgates、审核zero drift/cleanup，最后再更新Item/roadmap状态。
