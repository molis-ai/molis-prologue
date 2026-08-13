# WO-ITEM-01-006-A RC durable consumer handoff correction

> 本 correction 位于 accepted WO-ITEM-01-006 revision 2 与 WO-ITEM-01-007 之间，只补齐 RC staging 的 durable consumer handoff。它不重开已验收的 compiler/scanner/lease 设计，不改变 public package、BuildManifest、CleanConsumerRecipe 或 current root-only capability cut。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-006-A` |
| Design anchor / revision | `sdk-rc-durable-consumer-handoff-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `release/API mainline` / `M1→M8` |
| Design / implementation owner | ITEM-01；只写§6.1 exact四文件 |
| Direct predecessor | `WO-ITEM-01-006` revision 2，`done/accepted`，final Blocker/P1/P2=`0/0/0` |
| Direct successor | `WO-ITEM-01-007` revision 3；本 WO accepted 前只保持`ready/blocked` |
| Contract / Behavior | `CTR-ITEM-01-001/004`；`BEH-ITEM-01-001/004/005/006/007/010`；public Contract不修订 |
| Current cut | root `implemented`、20 subpath `unavailable`、无`package/native/**`；必须原样保持 |
| Final review | `ACCEPT`；Blocker / P1 / P2 = `0 / 0 / 0`；focused `14/14`、strict、API baseline、docs与exact四文件diff均通过 |

## 1. 功能与目标

Accepted WO-006 已能生成和重验真实 RC，但成功 staging 只持久化 tarball、SBOM、BuildManifest、CleanConsumerRecipe 和 VERIFIED marker。WO-007 的三条 pure seam还必须消费完整 `EntrypointPlan/1` 与 `ApiSurfaceReport/2`；让 clean consumer重新调用builder、repository planner/API producer或从tmp目录猜candidate，都会把上游truth重建成下游副作用。

本 correction 的用户结果是：一个 accepted external RC staging 自身携带同一candidate的完整 plan/report canonical bytes、一份无绝对路径的closed resource locator及其byte refs。Caller只需保留自己创建的external root、buildId与builder返回的locator ref，WO-007便能直接定位并重验所有五向identity inputs；它不需要也不得调用`buildSdkRc`、`prepareCurrentCandidate`、`inspectStaging`或读取repository source。

**Readiness裁决：`ready/ready`。** Current accepted symbols已足够冻结exact wire：

- `EntrypointPlan/1.planDigest = SHA256(UTF8("prologue-entrypoint-plan-v1\0" + canonicalJson(plan without planDigest)))`；
- `ApiSurfaceReport/2.digest = SHA256(UTF8("prologue-api-surface-report-v2\0" + canonicalJson(report without digest)))`，且current `parseApiSurfaceReport`接受最多`16_777_216` bytes的canonical report；
- `BuildManifest/2`与`CleanConsumerRecipe/2`已经携带`entrypointPlanDigest/apiReportDigest/declarationGraphDigest/tarballDigest/buildManifestDigest`交叉引用；
- `scratchRoot + buildId`已是accepted external staging address，缺少的只是durable locator bytes与caller可传递的locator byte ref。

因此没有Contract blocker，也没有缺失symbol。本 WO只升级ITEM-01 internal staging wire，不新增public SDK export或领域owner。

## 2. 必要背景与系统边界

```text
accepted WO-006 current candidate in memory
→ exact EntrypointPlan/1 bytes + exact ApiSurfaceReport/2 bytes
→ existing tarball/SBOM/BuildManifest/Recipe bytes
→ deterministic RcCandidateLocator/1 bytes
→ VERIFIED/2 binds all exact byte refs
→ accepted external staging + caller-held ExternalRcCandidateLocator/1
→ WO-007 reads fixed relative resources and performs pure five-way preflight
```

| 输入 / 输出 | Owner | 本 correction 的责任 |
|---|---|---|
| planner-produced `EntrypointPlan/1` | accepted WO-002 | 只canonical serialize、重算已有semantic digest、持久化；不建第二份21-row registry |
| producer-returned `ApiSurfaceReport/2` | accepted WO-004 | 只用current strict parser/semantic digest复验并持久化；不重建API |
| tarball/SBOM/BuildManifest/Recipe与scanner result | accepted WO-006 | bytes与schema保持不变；加入locator和VERIFIED refs |
| staging durability、inspection、lease/CAS | WO-006/本 correction | exact layout由5文件升为8文件；新文件进入原有FD/component/final-window oracle |
| downstream consumption | WO-007 | 只收external locator并读取accepted bytes；本 correction不install/typecheck/executeconsumer |

### 2.1 明确非目标

- 不修改 `BuildManifest/2`、`CleanConsumerRecipe/2`、`EntrypointPlan/1`、`ApiSurfaceReport/2` 或 public package/API wire。
- 不改 package/export/source binding、API baseline、scanner/policy/VENDOR、lock、`node_modules`、领域source、ITEM-02或任一其他Item。
- 不改变current root implemented + 20 unavailable、无native subtree的cut；不得因仓库已有其他source而激活subpath。
- 不publish、install、运行clean consumer、执行Corepack/pnpm/Cargo或联网。
- 不让 WO-007 import/call builder、release inspector、repository planner/API producer；不以static `FX-ITEM-01-006`、旧stdout、environment、tmp discovery或path glob代替durable candidate。
- 不增加普通source SHA/preimage gate、全树snapshot、zero-drift、evidence manifest、独立artifact目录或执行者/模型绑定。

## 3. 架构位置与调用链

所有digest均为lowercase `sha256:<64hex>`；canonical JSON使用current recursive UTF-16 code-unit key sort，array保留Contract顺序，只接受JSON-safe plain data与finite safe integer。

### 3.1 `entrypoint-plan.json`

- Bytes恰为 `UTF8(canonicalJson(current EntrypointPlan/1))`，**无** BOM、CR、NUL、leading/trailing whitespace或final LF；最大`1_048_576` bytes。
- Object顶层与21行entry都必须是current Contract exact keys；entries按specifier code-unit顺序、root implemented、20 unavailable，source refs与generated source digests不变。
- 持久化前与inspection时都重算`plan.planDigest`的current tagged preimage；`entrypointPlanRef = SHA256(exact file bytes)`。Semantic `planDigest`与byte-level `entrypointPlanRef`不得互换。

### 3.2 `api-surface-report.json`

- Bytes恰为current `parseApiSurfaceReport`的canonical document：`UTF8(canonicalJson(current ApiSurfaceReport/2))`，**无** BOM、CR、NUL、leading/trailing whitespace或final LF；最大`16_777_216` bytes。
- 必须由current parser完成closed schema、bounds、canonical round-trip与`prologue-api-surface-report-v2` semantic digest复验；报告仍恰含21个plan rows。
- `apiSurfaceReportRef = SHA256(exact file bytes)`；report内`digest`仍是semantic `apiReportDigest`，两者不得互换。

### 3.3 `rc-candidate-locator.json`

Locator是repository-independent resource index，不是published registry receipt。Bytes恰为canonical JSON + single LF，最大`16_384` bytes，wire为：

```ts
type RcCandidateLocatorV1 = Readonly<{
  schemaVersion: 1;
  packageName: "@prologue/sdk";
  packageVersion: string;
  artifacts: Readonly<{
    apiSurfaceReport: Readonly<{
      path: "api-surface-report.json";
      byteDigest: `sha256:${string}`;
      reportDigest: `sha256:${string}`;
    }>;
    buildManifest: Readonly<{
      path: "build-manifest.json";
      byteDigest: `sha256:${string}`;
    }>;
    cleanConsumerRecipe: Readonly<{
      path: "clean-consumer-recipe.json";
      byteDigest: `sha256:${string}`;
    }>;
    entrypointPlan: Readonly<{
      path: "entrypoint-plan.json";
      byteDigest: `sha256:${string}`;
      planDigest: `sha256:${string}`;
    }>;
    sbom: Readonly<{
      path: "sbom.json";
      byteDigest: `sha256:${string}`;
    }>;
    tarball: Readonly<{
      path: `prologue-sdk-${string}.tgz`;
      byteDigest: `sha256:${string}`;
    }>;
  }>;
}>;
```

顶层、`artifacts`与每个row都只允许上述exact keys；所有path必须是对应literal single-component basename，tarball basename必须由同一`packageVersion`唯一派生。Locator不含scratch root、buildId、repository path、PID、time、environment、source body或secret。`rcCandidateLocatorRef = SHA256(exact locator bytes)`。

### 3.4 `VERIFIED/2` 与 success layout

Successful staging regular-file exact set从5项升级为8项：

```text
VERIFIED
api-surface-report.json
build-manifest.json
clean-consumer-recipe.json
entrypoint-plan.json
rc-candidate-locator.json
sbom.json
prologue-sdk-<packageVersion>.tgz
```

`VERIFIED` bytes仍为canonical JSON + single LF，schema升为2且exact keys为：

```ts
type VerifiedMarkerV2 = Readonly<{
  schemaVersion: 2;
  state: "verified";
  tarballDigest: `sha256:${string}`;
  sbomDigest: `sha256:${string}`;
  buildManifestDigest: `sha256:${string}`;
  cleanConsumerRecipeDigest: `sha256:${string}`;
  entrypointPlanRef: `sha256:${string}`;
  apiSurfaceReportRef: `sha256:${string}`;
  rcCandidateLocatorRef: `sha256:${string}`;
}>;
```

Marker schema1与旧5-file layout在current inspector中稳定non-eligible；不就地升级旧buildId，不覆盖或自动续写accepted旧staging，新build使用新buildId。

### 3.5 Cross-binding matrix

Visible VERIFIED前以及release inspector初读/末读都必须逐条成立：

| Identity | Exact equality |
|---|---|
| plan semantic | `plan.planDigest = report.entrypointPlanDigest = manifest.entrypointPlanDigest = recipe.candidate.entrypointPlanDigest = locator.artifacts.entrypointPlan.planDigest` |
| API semantic | `report.digest = manifest.apiReportDigest = recipe.candidate.apiReportDigest = locator.artifacts.apiSurfaceReport.reportDigest` |
| declaration graph | `report.declarationGraphDigest = manifest.declarationGraphDigest`；21 entry state/path/declaration/member projection与recipe逐行相等 |
| manifest bytes | `SHA256(build-manifest.json) = recipe.candidate.buildManifestDigest = locator.artifacts.buildManifest.byteDigest = VERIFIED.buildManifestDigest` |
| tarball/SBOM/recipe bytes | 每份actual SHA-256分别等于其locator row与marker/current manifest或recipe ref |
| plan/report bytes | actual SHA-256分别等于locator row与`VERIFIED.entrypointPlanRef/apiSurfaceReportRef` |
| locator bytes | actual SHA-256=`VERIFIED.rcCandidateLocatorRef` |
| package identity | plan/report/manifest/recipe/locator的package name/version exact一致；current exact 21 rows仍为root implemented + 20 unavailable |

任一missing/extra/schema drift、semantic digest与byte ref混用、mixed candidate、same-semantic noncanonical bytes或locator path变化均为`PROVENANCE_INCOMPLETE`（commit前）或non-eligible `corrupt|tampered`（inspection），绝不产生/保留可授权VERIFIED。

## 4. 技术逻辑

### 4.1 External candidate locator 与下游边界

Caller-held transport locator恰为：

```ts
type ExternalRcCandidateLocatorV1 = Readonly<{
  schemaVersion: 1;
  scratchRoot: string;
  buildId: string;
  locatorRef: `sha256:${string}`;
}>;
```

- `scratchRoot`必须是caller创建并持有的canonical absolute repository-external real directory；`buildId`沿用WO-006 safe-id语法；二者不写入任一artifact。
- Builder CLI仍由caller显式提供`--scratch/--build-id`；success single-LF canonical stdout在原字段后增加`entrypointPlanRef/apiSurfaceReportRef/rcCandidateLocatorRef`，不输出scratch/path。
- Release inspect success projection增加同三refs，仍不输出absolute path。Lease schema2与CAS字段不变；`advanceReleaseFence`必须通过current inspector重新证明完整8-file candidate，不能只信旧lease projection。
- WO-007的唯一real candidate argv冻结为：

```text
["node","scripts/test-clean-consumer.mjs","--candidate-root","<caller canonical external root>","--candidate-build-id","<safe build id>","--candidate-locator-ref","<builder rcCandidateLocatorRef>"]
```

WO-007先在零consumer scratch write下，以固定`staging/<buildId>/rc-candidate-locator.json`读取并重验locatorRef，再只按locator的six fixed relative rows读取tarball/SBOM/manifest/recipe/plan/report。它不得调用builder、`prepareCurrentCandidate`、`inspectStaging`、scanner或repository producer；SBOM只用于locator byte consistency，pure seam仍消费recipe+plan+report+manifest+tarball identity。

Validation coordinator是调用这两条独立CLI的reviewer/CI：先在自己拥有的fresh external root执行accepted builder CLI，解析bounded success projection，再把同一root/buildId/ref传给WO-007 CLI，最后删除并以`lstat=ENOENT`证明整个external root absent。WO-007代码本身不创建或重建RC candidate，也不清理上游candidate；它只严格清理自己的consumer scratch。

### 4.2 Durable control order

Builder保留accepted compiler/scanner/candidate逻辑，只在artifact derivation后增加以下控制序：

1. 从已cross-bound的in-memory plan/report各构造两次exact bytes并逐字节相等；构造locator前计算所有artifact byte refs。
2. `INCOMPLETE`后沿原序写tarball、SBOM、manifest，再exclusive写plan、report、recipe、locator；每项file fsync + directory fsync，并在§6.2每个fault point保持non-publishable。
3. 对七份pre-marker artifact执行FD-bound open/fstat/read/fstat、root-to-leaf component pre/post identity、exact bytes与cross-binding重验。
4. 写`VERIFIED/2`作为visible commit；在移除INCOMPLETE前exact enumerate只允许`INCOMPLETE + 8 success files`，每项再次FD/component/bytes重验。
5. durable移除INCOMPLETE并证明ENOENT；success receipt前exact enumerate只允许8 success files，再对全部8项重读并比较同一file/component identity。Unexpected leaf、same-byte inode swap、alias/component drift或cleanup unknown均`STAGING_INCOMPLETE`。

Release inspector对8个leaf全部执行accepted initial/final FD-bound capture、component snapshot、same-file identity、exact layout与reconstruction window。Repository reconstruction仍只属于release authorization owner；WO-007不会调用它。Plan/report/locator任一tamper、schema1 marker、old layout、crash partial、new unknown leaf或same-byte replacement均non-eligible，lease/CAS不得前进。

Lease winner、holder idempotency、stale CAS、terminal reopen、cleanup proof与error redaction保持accepted WO-006 semantics。新refs不进入lease schema，因为manifest/recipe/marker/locator closed chain与每次`advanceReleaseFence`的fresh full inspection已绑定它们；禁止顺便升级lease或增加第二version owner。

## 5. Contract

### CTR-ITEM-01-001

- **Surface：** Package export resolver / clean package consumption的durable candidate input handoff；不新增runtime/public export。
- **输入 / 输出：** accepted `EntrypointPlan/1`、`ApiSurfaceReport/2`、`BuildManifest/2`、`CleanConsumerRecipe/2`、tarball/SBOM exact bytes → repository-independent `RcCandidateLocator/1`与caller-held external root/buildId/locatorRef；WO-007据此向既有三pure seam提供完整bytes。
- **稳定错误：** 本 correction production仍只使用`PROVENANCE_INCOMPLETE`与`STAGING_INCOMPLETE`；WO-007 pure seam继续使用既有`CLEAN_CONSUMER_*` closed errors，不新增public code。
- **Mock / 消费方：** `reproducible-build.test.ts`的真实external-fs/crash/tamper candidate oracle；唯一直接消费者是WO-007，后续ITEM-27/30只经accepted clean-consumer receipt间接消费。
- **版本：** EntrypointPlan `1`、ApiSurfaceReport `2`、BuildManifest `2`、CleanConsumerRecipe `2`均不变；新增internal `RcCandidateLocator/1`，不进入`@prologue/sdk` API report。

### CTR-ITEM-01-004

- **Surface：** Build identity / RC staging durable handoff correction。
- **输入 / 输出：** accepted current candidate与原五份artifact → exact 8-file success staging、`VERIFIED/2`、plan/report/locator byte refs、bounded builder/inspect projection；lease/CAS在fresh full inspection后才可前进。
- **稳定错误：** `BUILD_INPUT_INVALID`、`PROVENANCE_INCOMPLETE`、`BUILD_NON_DETERMINISTIC`、`RELEASE_VERSION_CONFLICT`、`STAGING_INCOMPLETE`；不新增code，全部继续canonical redaction。
- **Mock / 消费方：** Schedule/2 fault fixture、两棵真实external roots、FD/component/same-byte replacement oracle；消费者为WO-007、WO-009和release support，Mock/path existence不能替代real staging。
- **版本：** internal VERIFIED marker `2`、RcCandidateLocator `1`、ReleaseFaultSchedule `2`；BuildInput `1`、BuildManifest `2`、Recipe `2`、lease `2`与current root-only cut不变。

## 6. 行为与边界

### 6.1 Exact implementation allowlist

只允许：

```text
scripts/build-sdk-rc.mjs                                      (modify)
scripts/release-staging.mjs                                  (modify)
packages/sdk/test/governance/reproducible-build.test.ts       (modify)
packages/sdk/test/fixtures/item-01/release-crash-v2.json      (create)
```

明确禁止修改existing `release-crash-v1.json`、`clean-consumer-v1.bundle.json`、package/lock/API baseline、generator/API/scanner production与fixture、VENDOR/policy、WO-007 implementation paths、其他Item、`node_modules`或repo-local generated output。实现状态投影另由设计/评审者在代码验收后更新，不在implementation diff内。

### 6.2 `FX-ITEM-01-008` revision 2 fault fixture

新文件是closed `ReleaseFaultSchedule/2`，顶层exact keys仍为`schemaVersion/fixtureId/crashPoints/tamperTargets/oracle`，`schemaVersion=2`、`fixtureId=FX-ITEM-01-008`。Exact ordered rows：

```text
crashPoints = after-incomplete,after-compile,after-tarball,after-integrity,
              after-sbom,after-manifest,after-entrypoint-plan,
              after-api-surface-report,after-recipe,after-candidate-locator
tamperTargets = tarball,sbom,manifest,entrypoint-plan,api-surface-report,
                recipe,candidate-locator,verified-marker
```

Oracle exact保持：`afterCrash={eligibleForAuthorization:false,publishable:false}`、`afterTamper`同值、`afterSuccessfulRebuild={status:"verified",byteIdenticalTarball:true}`。每个row必须实际命中一次并计数；不能只检查fixture shape。旧v1保留为历史文件但不再是current test input。

### 6.3 Existing fourteen titles必须原样保留

`reproducible-build.test.ts`仍恰好14个top-level `RC2-01`～`RC2-14` title，不增加、删除、改名或弱化原oracle；在现有title内补强：

| Existing title | Correction assertion |
|---|---|
| `RC2-01` | builder/inspect success stdout exact增加三ref；invalid argv、stream failure仍closed/redacted/pre-FS |
| `RC2-05` | 两棵隔离root的plan/report/locator/marker bytes与refs也byte-identical；success exact 8-file layout |
| `RC2-07` | missing/extra/old schema/mixed semantic或byte ref的plan/report/locator都走真实durable path，零VERIFIED |
| `RC2-09` | Schedule/2十个crash point全部non-eligible，新buildId重建同candidate |
| `RC2-10` | 八个tamper target逐项真实mutation，另含unexpected leaf与same-byte inode replacement，全部non-eligible/zero authorization |
| `RC2-13` | tracked spec仍schema1；generated recipe与durable plan/report/manifest/tarball/locator exact五向identity，row/declaration/member mutants失败 |
| `RC2-14` | external root只存在caller argv；artifact/stdout/inspection/error/stack无absolute path、body、secret或native cause |

其余RC2 title继续证明current package、root-only cut、真实TypeScript/API/scanner、scratch、lease/CAS、cleanup与redaction。Fixture shape、path existence、marker existence或“某种throw”都不能替代行为oracle。

## 7. 验收

所有命令`cwd=/Users/yijunwang/code/prologue`，不运行package manager、不联网、不写evidence/artifact目录：

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/reproducible-build.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --allowJs --checkJs --skipLibCheck false scripts/build-sdk-rc.mjs scripts/release-staging.mjs packages/sdk/test/governance/reproducible-build.test.ts
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
```

Focused仍必须14/14且所有fixture rows计数exact；strict/API/docs均exit0。实现者另执行现有builder/release module-import与invalid-argv direct probes，确认新增success projection没有放宽failure output。

- [x] Allowlist exact四文件，旧fault fixture与clean spec未改；无package/lock/product/API/scanner/WO-007 diff。
- [x] Success staging exact 8 files；plan/report exact bytes、locator schema、VERIFIED/2与§3.5全部refs可独立重算。
- [x] Builder commit前后与inspector reconstruction前后都对新三文件执行FD/component/layout/identity oracle；crash/tamper/unknown leaf/same-byte replacement fail closed。
- [x] Caller可从builder bounded stdout取得`rcCandidateLocatorRef`，用root+buildId+ref定位真实external candidate；任何artifact/receipt/error不含absolute root。
- [x] Current root implemented + 20 unavailable、tarball contents、BuildManifest/2、Recipe/2、lease schema2与public API均不变。
- [x] Test-owned roots在所有结局严格rm并以`lstat=ENOENT`证明absent；cleanup unknown覆盖success。

## 8. 失败与恢复

- 开工前若current WO-006 exact symbols、report parser bounds或四文件owner不同，零实现并报告exact symbol/owner；不得改public Contract或相邻owner补洞。
- 任何pre-VERIFIED失败保留INCOMPLETE/FAILED且non-eligible；旧buildId不续写，新尝试使用新buildId。Visible commit后的abort只完成full reinspection，不反转verified bytes。
- Partial/schema1/old5-file staging只inspect为non-publishable；不自动迁移、覆盖、publish或根据旧stdout恢复。
- 实现若需要改BuildManifest/Recipe/plan/report wire、current capability cut、lease schema、package/API/scanner或allowlist外文件，立即停止并把本 WO转blocked重新设计。

## 9. 开工顺序

1. 确认本页`ready/ready`、accepted WO-006与shared diff；只读取current四candidate和必要owner source。
2. 先完成exact plan/report/locator/marker derivation与schema validators，再扩大durable write/layout/inspection window。
3. 切换到`ReleaseFaultSchedule/2`并在原14 title内补强真实crash/tamper/cross-bind/locator oracle；不得新增矩阵title。
4. 按§7依次运行focused、strict、API baseline、docs；检查scoped diff与whitespace，不运行package manager。
5. Handoff只报告四文件diff、14/14与fixture row counts、strict/API/docs、external tmp cleanup及未决项；不报告普通source SHA、全树snapshot、evidence manifest或执行者身份。

本 WO accepted后，设计者只需把WO-007的唯一predecessor blocker由`pending WO-006-A`投影为closed并将execution升`ready`；WO-007不得因本 correction重新设计或回调上游producer。
