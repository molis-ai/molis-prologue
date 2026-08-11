# WO-ITEM-33-008 Existing public surface / API / packed consumer conformance

> 本文件是 `ACT-ITEM-33-008` 的唯一技术任务书。本 WO 只验证 ITEM-03 / ITEM-01 owner 已完成的 public/package 交付，不新增 facade、subpath、package export 或产品实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-33` / `ACT-ITEM-33-008` |
| 主题 | existing public fields、API minor、real tarball / clean-consumer conformance |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / Item exit |
| Requirement | `M-11` opt-in usage visible through existing Model contract |
| 前置 WO | `WO-ITEM-33-007 done`；ITEM-03 Model option amendment、future collision-free M-11 UsageReceipt additive WO 与 ITEM-01 API/package/clean-consumer owner WOs `done` |

## 当前结论

**不可开始实现。** Current `@prologue/sdk` 尚无 ITEM-33 fields，current ITEM-03 source 也未实现 target Model/Usage contracts；ITEM-01 clean-consumer CLI 仍不存在。ITEM-33 不能通过修改 package exports、API baseline 或 source facade 来越过这些 owner blockers。

| Blocker | Owner | Exact unlock |
|---|---|---|
| `ModelCallOptions.promptCache?` 不存在 | ITEM-03 | additive owner WO `done`；field/type/version/current source + focused tests green |
| `UsageReceipt.promptCache?` 不存在 | ITEM-03 future collision-free M-11 UsageReceipt additive WO | ITEM-03 owner先分配collision-free WO ID；additive field、proposal接收ITEM-33 safe cache projection与focused source/tests green；不得修改WO-013 P0 completion |
| API Report / compatibility 未更新 | ITEM-01 | owner WO `done`；current report 与 `minor` text/JSON checks green |
| Tarball / clean consumer activation cut 未更新 | ITEM-01 | build/package/clean-consumer owner WOs `done`；real current tarball + external offline consumer green |
| Pure rows / TestKit 未完成 | WO007 | current named exports、closed rows、all 44 BEH mapping与commands green |
| Exact owner paths / direct gates 未确认 | ITEM-33 maintainer | 完整复读current owner source/tests/API/package truth并运行exact direct argv |

闭合前，**current implementation write allowlist = `∅`**。

## 1. 功能与目标

本 WO 在 owner public/package change 完成后，只增加 public conformance tests：

1. 从 real packed `@prologue/sdk` root import 现有 `ModelCallOptions` 与 `UsageReceipt`，证明两个 additive optional fields 可编译、可运行；
2. 证明omitted / disabled对P0 consumer零行为漂移，best_effort / required × observation-present / observation-absent的public projection符合CTR-003/008；
3. 证明 package 没有新增 `@prologue/sdk/prompt-cache` subpath、第二 facade 或 consumer deep import；
4. 运行 API Report、minor compatibility、package integrity、reproducible tarball 与 external clean consumer gates。

用户结果：现有App仍按原Model API调用；显式`best_effort|required`才请求cache control。App能从同一`UsageReceipt`读取safe、typed usage与best-effort not-applied reason，但看不到provider raw、internal refs/version/digests，也不需要绑定Provider-specific API。

非目标：修改 `ModelCallOptions` / `UsageReceipt` source、导出新 subpath、更新 API baseline/package manifest/lockfile、实现 Provider adapter、构建第二 runtime facade、发布 registry、真实联网/计费 smoke、UI 或 telemetry writer。

## 2. 必要背景与系统边界

V1 public placement 已经冻结为两个 existing-interface additive optional fields：

```ts
interface ModelCallOptions {
  readonly promptCache?: PromptCachePreferenceV1;
}

interface UsageReceipt {
  readonly promptCache?: PromptCacheUsageV1;
}
```

- Preference only supports `disabled | best_effort | required`；omitted exact等于disabled。Best-effort是closed first-class mode，不是silent optional fallback；不存在caller breakpoint、caller TTL或provider-specific control object。
- 三个opt-in dispositions时public field必须存在。若observation absent，read/write/outcome/observed retention都是typed unknown，不能造0、miss、default retention或observation digest；`best_effort_not_applied`必须含requested mode/retention与closed reason。
- `not_requested` 只在 Provider actual closed observation 存在时投影；没有 observation 时 field 可 omitted。
- Public cache usage没有Attempt/provider/ref/semanticVersion/invocation/use-lease/receipt/binding/control/observation digest，也不改base input/output tokens或cost；public metric/outcome/retention aliases独立声明，不indexed-access/re-export internal Provider observation type。Application mode、base-token relation、retention duration/refresh只留在ITEM-03/33 internal contract，不复制raw provider字段进public。
- API/source/version/build changes 全由 ITEM-03 / ITEM-01 owner WOs 完成。本 WO 只对 current artifact 做 read-only / test-only 验证。

## 3. 架构位置与调用链

```text
clean App consumer
  → import type { ModelCallOptions, UsageReceipt } from "@prologue/sdk"
  → existing ITEM-03 Model facade(options.promptCache?: disabled|best_effort|required)
  → ITEM-03/11/12/04 owner pipeline + ITEM-33 pure reducers
  → existing UsageReceipt.promptCache? safe projection
  → App / ITEM-08 / ITEM-24 read-only consumption

current source + API report + build plan
  → ITEM-01 real npm tarball
  → external empty offline clean-consumer scratch
  → root import / strict typecheck / deterministic TestKit execution
  → cleanup + absence proof
```

| Owner | 本 WO 读取 | 本 WO 不得写 |
|---|---|---|
| ITEM-03 | public Model option、UsageReceipt、runtime/TestKit consumer path、semantic version | interface/source/facade/adapter/parser |
| ITEM-01 | API report、compat classifier、build/tarball/package-integrity/clean-consumer gates | baseline、exports、package manifest、build scripts |
| ITEM-33 WO001～007 | public semantics、closed rows、pure-reducer exports/results | production reducers、fixtures owned by earlier WOs |
| App / ITEM-08 / ITEM-24 | root-import read-only consumer behavior | usage receipt、Attempt、raw/internal data |

## 4. 技术逻辑

### 4.1 Closed consumer fixture

`public-consumer-v1.ts` must export a frozen exact fixture containing:

- root specifier exactly `@prologue/sdk`；existing type imports exactly `ModelCallOptions,UsageReceipt`；
- literal consumer source for compile-positive omitted、disabled、best_effort、required cases；
- literal compile-negative invalid mode/retention/extra keys、internal fields、provider-specific control；
- runtime rows using the current public deterministic Model TestKit path supplied by ITEM-03, with exact public receipt/error projections；
- forbidden specifiers/tokens exact set：new prompt-cache subpath、`src/`/`dist/` deep imports、internal type names、raw provider fields、Adeptify imports；
- expected API member additions and current package export set, frozen only after owner WOs finish。

Fixture values must be literal or reuse WO007 independent public expectations. It cannot import production canonicalizer/projector to generate expected, embed absolute paths/secrets, mutate package fixtures or invoke network.

### 4.2 Compile and runtime scenarios

| Scenario | Required assertion |
|---|---|
| Existing consumer, property omitted | compiles without source change；P0 runtime/base UsageReceipt projection byte-identical；cache-specific downstream calls=0 |
| Explicit disabled | same as omitted；no capability/Policy/Context/prefix/breakpoint call |
| Best-effort applied + reported/absent observation | public field exact safe requested/disposition/metrics/outcome/retentions；absent typed unknown；base fields unchanged |
| Best-effort not applied | all four reasons；public field保留requested/not-applied/reason；observation present/absent独立；base call仅在base egress allowed时继续 |
| Required applied + reported/absent observation | public field exists；reported或typed unknown；no fake observation ref/protocol/digest |
| Not requested + automatic reported usage | public field may exist with `requestDisposition=not_requested` and actual reported metrics |
| Not requested + no observation | public field omitted；not interpreted as zero |
| Required unavailable / Policy denied | Provider option=`MODEL_OPTION_UNSUPPORTED`；Policy exact ITEM-12 code；network=0；no automatic failover |
| Module/slot/core Usage unavailable | explicit opt-in=`CAPABILITY_UNAVAILABLE`；omitted/disabled P0 behavior unchanged；network=0 |
| Base egress hard deny / auto-cache unacceptable | best-effort与required都沿ITEM-12 exact code失败；不得变`control_not_authorized` |
| Cache-only malformed observation | valid base terminal remains success；required_applied public field remains typed unknown，not_requested omits；bounded safe diagnostic |
| Explicit retry / failover | new Attempt and fresh proof/control；same semantics可current但old control rejected；terminal replay uses no network；dispatch后不去control retry |

Runtime rows use the existing public Model TestKit owned by ITEM-03. They must not export or deep-import `createPromptCacheReducerTestKit`, patch provider raw frames, or treat pure Mock as real security/economic behavior。

### 4.3 API / package invariants

1. API Report change is additive to the two existing interfaces and classified `minor`; removal, required field, changed base member or new subpath fails。
2. Root export resolves from packed package; source-worktree fallback, workspace/path/link/git dependency, repository deep import and unpublished declaration path fail closed。
3. Package `exports` exact set has no prompt-cache subpath. Prompt-cache value types are reachable through existing properties; no second facade is introduced。
4. Real tarball passes current source/API/build/package-integrity identity checks before consumer materialization。
5. Clean consumer lives under a fresh external OS temp root, installs only the current local tarball offline through ITEM-01 owner harness, typechecks with the installed TypeScript binary, runs deterministic public behavior, then removes scratch. Cleanup or absence proof failure fails the test。
6. Repeated/fresh-process runs are byte-identical for same inputs；different tarball/API identity cannot reuse state or result。API source oracle拒绝独立provider-attachment ref kind、public invocation/use-lease/application/base-token raw facts、public indexed access to `ProviderPromptCacheObservationV1`与ITEM-33 public error codes。

### 4.4 Source / artifact conformance

Blockers闭合后，test直接使用current owner source/API Report与packed package，并通过TypeScript AST和package metadata parsing验证：

- consumer imports are static string literals from root only；no dynamic import、`require`/`createRequire`、eval、custom loader；
- no new public facade/subpath/deep import and no direct internal reducer/TestKit dependency；
- both fields are optional + readonly and carry exact target types；best-effort disposition/reason、unknown/zero and present/absent remain distinguishable；public aliases independently declared；
- public result/error/log snapshots contain no raw prompt/tool schema/reasoning/credential/endpoint/path/stack/internal invocation/use-lease/refs/version/digests；
- actual Git diff仅含本WO two-file allowlist；owner read-only files无修改。

## 5. Contract

### `CTR-ITEM-33-008`

- **Surface：** existing root `@prologue/sdk` `ModelCallOptions.promptCache?` and `UsageReceipt.promptCache?` only；no new facade/subpath。
- **输入 / 输出：** packed consumer supplies omitted/disabled/best_effort/required preference through existing Model call；receives existing UsageReceipt with optional safe projection or exact public pre-dispatch error。
- **Stable errors：** existing owner public vocabulary only：malformed=`MODEL_INPUT_INVALID`、module/slot=`CAPABILITY_UNAVAILABLE`、Provider option=`MODEL_OPTION_UNSUPPORTED`、Policy=ITEM-12 accepted code。ITEM-33 internal reasons/diagnostics不进public union；package/API/consumer gate errors remain ITEM-01 internal validation errors。
- **Port / Mock：** uses ITEM-03 public deterministic Model TestKit and ITEM-01 real tarball/clean-consumer harness；no raw Provider parser、network、Host/security/economic claim。
- **真实消费者：** App adapter、ITEM-08 workflow、ITEM-24 safe event projection，以及 third-party clean consumer；all read-only on cache projection。
- **Version：** ITEM-03 public minor candidate。Optional field additions 可 minor；required/default-on、unknown→zero、new subpath 或 base UsageReceipt semantic drift 是 breaking。

## 6. 行为与边界

### Conditional implementation allowlist

- `packages/sdk/test/item-33/public-consumer.test.ts`
- `packages/sdk/test/item-33/fixtures/public-consumer-v1.ts`

### Denylist

- all production source、ITEM-03/01 owner tests/fixtures/scripts/docs、WO001～007 files；
- package/API baseline/exports/manifest/lock/build config、roadmap/product docs、other Item、`node_modules/**`；
- new public file/facade/subpath、deep import、raw Provider frame/parser、network/key/credential/Host；
- source-worktree fallback、online registry、workspace/path/link/git dependency、mutable fixture/global cache；
- generated repository artifact/result directory、public internal refs/version/digests、real savings/TTL/privacy/security claim。

This WO directly covers `CTR-ITEM-33-008` and `BEH-ITEM-33-001/003/004/005/008/013/016/017/019/021/023/024/032/035/037/038/041/042/043/044`。其余BEH通过WO007 full matrix与WO005/006 integration suites保持green；不能在public consumer复制另一套control/Usage append/settlement实现。

## 7. 验收

转`ready`前确认closed consumer fixture grammar/cases、public named members、API report additive diff、package export set、tarball/clean-consumer recipe与direct commands。Current owner files未完成，不得编造结果或声称下列commands已通过。

| 类别 | 必验矩阵 |
|---|---|
| 正向 | omitted/disabled compatibility；best_effort applied/not-applied four reasons；required present/absent observation；not_requested/not-applied actual report；root packed import；App/ITEM-08/ITEM-24 read-only projection |
| 负向 | invalid preference/retention/extra/internal fields；public invocation/use-lease/application/base-token/provider raw fields；module/slot unavailable、automatic-only required option/Policy errors、base hard deny不能降级；new subpath/deep import；wrong API/tarball identity；all cache diagnostics preserve valid base result |
| 边界 | public string/number/array limits exact/+1；reported zero vs unknown；field omitted vs present；max safe error/event size |
| 恢复 | append/orphan invisibility/terminal-bind response-loss rows remain owner-green；fresh packed consumer after interruption；scratch cleanup and absence proof |
| 并发 | two external consumers isolated；same tarball deterministic；different tarballs no cache reuse；same semantics/different Attempt controls isolated；ITEM-04 one terminal writer behavior unchanged |
| 安全 | offline local tarball only；no source fallback/raw/path/secret/stack/internal invocation/use-lease/digest；no provider-attachment kind/public Provider indexed alias/ITEM-33 public errors；static imports；artifact integrity + redacted output |

Blocked 阶段 target public files / clean-consumer CLI 不存在；以下是 owner completion 后的 direct argv target，不得在当前记录为 pass：

```text
node node_modules/vitest/vitest.mjs run --no-cache --pool=forks --maxWorkers=1 packages/sdk/test/item-33/public-consumer.test.ts packages/sdk/test/governance/api-report.test.ts packages/sdk/test/governance/package-integrity.test.ts packages/sdk/test/governance/reproducible-build.test.ts packages/sdk/test/governance/architecture.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/test/item-33/public-consumer.test.ts packages/sdk/test/item-33/fixtures/public-consumer-v1.ts
```

```text
node scripts/test-clean-consumer.mjs --fixture FX-ITEM-01-006
node scripts/generate-api-report.mjs --print-json
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-api-compat.mjs --release-type minor --format json
node scripts/check-api-compat.mjs --release-type minor --format text
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
node scripts/check-docs.mjs
```

`scripts/test-clean-consumer.mjs` 是 ITEM-01 owner target，current path 为 missing；只有其 owner WO `done`、current bytes 复核且 direct help/fixture contract 匹配后才可解除本 WO blocker。ITEM-33 不创建或修改该脚本。

## 8. 失败与恢复

- API report、tarball identity、package integrity、consumer compile/runtime 任一失败，都不能用 baseline update、source fallback、online registry 或新 subpath 绕过。
- Test timeout、signal、nonzero、malformed child output、cleanup failure 或 scratch absence proof failure 必须 fail；stdout/stderr snapshot 有界脱敏，不含 temp absolute path、stack、raw prompt 或 internal digest。
- Build/consumer interrupted before success produces no completion fact。Fresh restart revalidates current source/API/tarball identities and creates a new external scratch；不复用 partial install。
- Dispatch后Usage append/terminal ref-bind不确定只走ITEM-03 WO-013 / ITEM-04 unknown/reconcile。Public consumer不得生成post-dispatch cache settlement error、second receipt、late attach、去control retry或自动network replay。
- Concurrent consumers 各自使用独立 temp/store；repo write count 为 0。Same inputs deterministic；different tarball/API identity 不共享 cache。
- Rollback 只删除本 WO 两个 test-owned files；public/package owner changes 由其 owner 独立回滚，ITEM-33 不触碰 baseline 或 manifest。

## 9. 开工顺序

1. Confirm WO007、ITEM-03 Model option amendment与future collision-free M-11 UsageReceipt additive WO、ITEM-01 API/build/package/clean-consumer WOs are `done`；复读全部current source/tests/API/package truth并运行owner gates。
2. 核对two-file allowlist、exact public members/API diff/export set、consumer fixture cases、tarball/recipe与direct argv；独立review后才可改为`ready / ready`。
3. 实现 closed fixture 与 public consumer test；运行 focused/strict/API/compat/package-integrity/reproducible-build/clean-consumer/architecture/docs gates，验证 external scratch cleanup。
4. **DoD：** CTR-008六要素、listed BEH与WO007 full matrix全部green；only existing root fields；minor API classification；real tarball clean consumer；P0 omitted behavior unchanged；best-effort dispositions/reasons；existing owner errors；independent public-safe aliases；actual Git diff仅含allowlist。
5. **Handoff / Item exit：** 记录owner/API/tarball facts与实际passed commands；返回README/roadmap owner做状态更新。本WO不修改README/roadmap/API/package files、不生成额外结果目录。
