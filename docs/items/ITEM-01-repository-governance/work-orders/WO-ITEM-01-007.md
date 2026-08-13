# WO-ITEM-01-007 技术任务书（revision 3 durable-handoff projection）

> Revision 3机械消费已accepted `WO-ITEM-01-006-A`冻结的durable plan/report/locator wire；执行者不得自行回调builder或repository producer绕过。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M8` |
| Direct predecessor | `WO-ITEM-01-006-A` revision 1，`done/accepted`，final Blocker/P1/P2=`0/0/0`；其前置WO-006 revision 2已`done/accepted` |
| Current readiness | `ready/ready`；无execution blocker |

## 1. 功能与目标

SDK 使用者能复制一个长期保留的最小示例，在不引用 Prologue 仓库源码的空项目中安装已验收 tarball、完成类型检查并运行 Node 入口。

**本次交付：** 交付 source-plan-bound clean consumer：以 schema-2 recipe 和三条同步 pure seam先闭合五向 candidate identity/21-row execution plan，再只从 accepted RC tarball离线安装、逐 target resolution/declaration-typecheck、只执行 implemented∩node，并生成不冒充 capability 的 CleanConsumerReceipt。

**Readiness裁决：`ready/ready`。** WO-006-A已`done/accepted`并把此前三个设计缺口全部冻结：successful external staging持久化canonical`EntrypointPlan/1`、`ApiSurfaceReport/2`和`RcCandidateLocator/1`，caller以external root+buildId+locatorRef定位同一candidate。本页独立governance test owner与direct argv均已冻结，当前没有Contract、symbol或execution blocker。

## 2. 必要背景与系统边界

历史 WO-ITEM-01-006/旧 contract test 曾在没有 source-plan truth 时执行20个Node target，错误地把可解析空模块接近于能力。Current accepted 006已在repository-external staging生成同一candidate的BuildManifest-bound schema-2 recipe；007仍必须先用pure seams机械派生root-only execution matrix，再由真实离线安装证明，不允许执行者猜readiness。

**系统位置：** 它位于发布产物与真实 App adapter 之间，只消费 accepted RC tarball，不拥有 SDK 构建、公开 API、Host/Tauri runtime 或发布状态机。

**上游已冻结事实**

- WO-ITEM-01-006 revision 2已`done/accepted`；correction WO-ITEM-01-006-A revision 1是本页唯一直接前置。旧r22 manifest或旧5-file staging仅是历史实现证据，不能供本revision安装或验收。
- Tracked `FX-ITEM-01-006` 保持schema 1是正确current truth：它是无动态candidate digest的`CleanConsumerRecipeSpec/1`，不是待升级recipe，也不是passed build。WO-006从该spec生成external `clean-consumer-recipe.json`，其wire才是`CleanConsumerRecipe/2`。
- WO-006-A签发的successful staging exact 8-file set含`entrypoint-plan.json`、`api-surface-report.json`与`rc-candidate-locator.json`，`VERIFIED/2`反向绑定其byte refs；WO-007只接受这个wire。Entrypoint plan最大1 MiB、API report最大16 MiB、locator最大16 KiB，均按006-A exact canonical bytes/schema/digest复验。
- 当前 source plan 是 root implemented + 20 unavailable。所有 21 target 可做 resolution/declaration typecheck，但 Node runtime exact execution set 只有 root；host/tauri 与其余 unavailable 都是 not_applicable/unavailable。
- 公开入口、candidate identity 和 package truth 以 CTR-ITEM-01-001/003/004/005 的当前 frozen digest 为准；contract test suite只使用synthetic输入验证三pure seam，不调用buildSdkRc或替代真实install。

### 2.1 唯一current blocker与已关闭设计缺口

- **CLOSED-PREDECESSOR。** `WO-ITEM-01-006-A`已达到`done/accepted`；focused 14/14、strict、API baseline、docs与8-file staging/locator handoff全部通过。本页只做readiness投影，Contract、allowlist、argv与cases均未改变。
- **CLOSED-01 durable identity：** plan/report canonical bytes、semantic digest、byte refs、locator与VERIFIED/2 cross-bind已由006-A §3冻结；本页不再选择authority，也不得重建。
- **CLOSED-02 locator/argv：** `--candidate-root/--candidate-build-id/--candidate-locator-ref`闭合定位caller-owned external staging；禁止tmp discovery、stdout历史、environment或repo source fallback。
- **CLOSED-03 independent oracle owner：** `packages/sdk/test/governance/clean-consumer.test.ts`是唯一独立pure-seam test owner，§6/§7已冻结exact allowlist与focused argv；它不build/installcandidate。

本页没有其他owner/symbol/Contract blocker。若006-A实际实现偏离exact wire，先修006-A或重开设计，不能在WO-007增加compat parser或producer callback。

**下游消费者**

- 后续 starter/template 和 consumer migration Work Order 会把该示例作为 package-only 最小集成基线。
- 如果示例偷用 workspace link、deep import 或仓内源码，后续 App 会在发布包外部失效并掩盖真实兼容缺口。

**不做**

- 不重新构建或发布 SDK tarball。
- 不证明 Tauri Host 可执行；本任务只做 tauri-only export 的类型和形状检查。
- 不引入 React、UI、Provider key、网络 smoke 或任一真实消费者的产品对象。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | test-clean-consumer candidate reader<br>ITEM-01 | caller external root + buildId + locatorRef → exact locator/tarball/SBOM/recipe/plan/report/manifest bytes | fixed relative reads only；FD/component initial/final capture；zero repository producer call |
| 2 | validateCleanConsumerRecipe<br>ITEM-01 | locator-bound generated recipe canonical bytes → deep-frozen CleanConsumerRecipe/2 | pure; zero I/O；tracked FX仅是上游spec |
| 3 | deriveCleanConsumerExecutionPlan<br>ITEM-01 | validated recipe + exact durable EntrypointPlan/API report/BuildManifest digests → 21-row identity-bound plan; current execution set=root | pure; fails before consumer scratch/install |
| 4 | scripts/test-clean-consumer CLI<br>ITEM-01 | accepted tarball + frozen plan + exact three example files → 21 observed resolution/typecheck/execution rows | OS mkdtemp external root; fixed offline pnpm install; no builder/repository/network/workspace |
| 5 | createCleanConsumerReceipt<br>ITEM-01 | frozen plan + exact observed rows + opaque scratch ref + cleanup state → canonical deep-frozen CleanConsumerReceipt/1 | pure; CLI writes only bounded stdout receipt |
| 6 | clean-consumer.test.ts<br>ITEM-01 governance | synthetic schema-2 recipe/plan/report/manifest matrix + tracked example bytes → pure-seam/mutation result | never builds, inspects staging, installs or calls product CLI；independent mechanism oracle |

## 4. 技术逻辑

### 模块职责

- **RESP-01** The example owns only package metadata, TypeScript config and public-import consumer code.
- **RESP-02** The focused regression CLI owns fixed artifact reads, external install/execute and receipt write; the independent contract test owns independent pure-seam/mutation acceptance and never calls the product builder or install path.

### 必须实现的机制

- **MECH-01** Validate WO-006-A `RcCandidateLocator/1` by exact canonical bytes/ref, then fixed-read and reconcile canonical closed generated CleanConsumerRecipe/2、EntrypointPlan/1、ApiSurfaceReport/2、BuildManifest/2与tarball identity before any repository or consumer scratch write. Locator/SBOM/VERIFIED不作为pure seam参数；它们只证明这些bytes属于同一accepted staging。
- **MECH-02** deriveCleanConsumerExecutionPlan resolves the exact 21-row state/environment/target/declaration/member projection, requires resolution and declaration typecheck for every row, but sets execution=passed iff state=implemented and environment includes node; current exact execution set is only root.
- **MECH-03** Materialize the recipe's exact package.json/src/index.ts/tsconfig.json, then install only the locator-selected local tarball with fixed corepack pnpm offline argv and a scratch-local empty store; reject workspace/path/git/link/range/url/registry fallback, deep/private/Adeptify imports and repository source access before install.
- **MECH-04** Expose exactly validateCleanConsumerRecipe, deriveCleanConsumerExecutionPlan and createCleanConsumerReceipt as synchronous pure deep-copy/deep-freeze seams; CLI does not duplicate their rules and guarded module import causes no execution side effect.
- **MECH-05** Create one canonical receipt from exactly 21 unique observed rows: every resolution/typecheck passed, execution equals the frozen plan, unavailable remains not_applicable/unavailable, scratchRef is opaque and cleanup=completed.

### Candidate reader与CLI exact protocol

CLI只接受以下一个shape或单独`--help`；key不得缺失/重复/extra：

```text
--candidate-root <canonical absolute repository-external real directory>
--candidate-build-id <[A-Za-z0-9][A-Za-z0-9._-]{0,127}>
--candidate-locator-ref <sha256:lowercase-64hex>
```

它先以`<root>/staging/<buildId>/rc-candidate-locator.json`为唯一入口，按WO-006-A `RcCandidateLocator/1`的16 KiB bound、fatal UTF-8、canonical JSON+single LF、exact keys/path literals与caller ref验证；随后只读取locator列出的tarball/SBOM/manifest/recipe/plan/report。Plan最大1 MiB且无final LF，report最大16 MiB且无final LF，其他文件沿各自current bound/wire。所有leaf使用FD-bound open/fstat/read/fstat，root-to-leaf component在初读与final reread前后identity exact相同；布局/marker authorization仍由上游006-A拥有，consumer不扫描目录也不调用inspector。

六份bytes在创建consumer scratch前完成：actual byte digest与locator exact相等；plan/report semantic digest、manifest/recipe/tarball五向identity与21 row projection通过三pure seam；SBOM bytes只证明locator-selected staging consistency，不成为clean-consumer plan参数。任一same-byte inode/component replacement、noncanonical/schema/row/digest mismatch或unsafe locator都在零install/零consumer scratch下以现有closed `CLEAN_CONSUMER_*`错误失败。

CLI把已验证tarball bytes复制到fresh consumer root固定`vendor/prologue-sdk.tgz`，绝不在install时重新path-read上游candidate。Success stdout恰为canonical `CleanConsumerReceipt/1 + LF`，stderr empty、exit0；ordinary failure stdout empty、stderr恰`<stable CLEAN_CONSUMER_* code>\n`、exit1。Error/message/stack不得含absolute root、command output、source body、package bytes、environment、secret、errno/cause或native stack。stdout/stderr stream failure必须settle nonzero且不得产生passed receipt。

External RC root由调用本CLI的release/CI coordinator拥有：它把accepted WO-006-A builder handoff中的三个literal值填入argv，consumer完成后再删除整棵RC root并`lstat=ENOENT`。Coordinator不在本WO implementation allowlist，也不进入product module；WO-007只清理自己创建的consumer root/store/node_modules并逐根证明absent，cleanup unknown固定覆盖为`CLEAN_CONSUMER_CLEANUP_FAILED`。

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| precondition_pending | accepted 006-A locator/VERIFIED refs, canonical schema-2 recipe, plan, API report, BuildManifest and tarball five-way identities all match | ready_to_consume | exactly 21 unique target rows<br>current M1 plan has one implemented root and twenty unavailable rows<br>three synchronous pure seams are importable without CLI side effects<br>no example or consumer scratch write has occurred before identity validation |
| precondition_pending | predecessor, recipe schema/digest, plan state or candidate identity differs | blocked | zero passed receipt<br>zero repository or external install side effect<br>requires predecessor acceptance and Work Order update |
| ready_to_consume | offline install plus resolution/typecheck/execution matrix completes | receipted | all 21 rows resolution=passed and declarationTypecheck=passed<br>execution passed exactly for implemented-and-node rows<br>unavailable/tauri-only rows are not_applicable and never capability evidence<br>external scratch cleanup completed |

### 禁止替代实现

- **NO-01** Do not import/call/spawn `buildSdkRc`, `prepareCurrentCandidate`, `inspectStaging`, planner/API/scanner/repository producer or otherwise rebuild/re-authorize the candidate; do not install @prologue/sdk from a workspace, directory, symlink, git URL, registry fallback or repository source path.
- **NO-02** Do not deep import dist files, skip an implemented Node entry, execute unavailable/Tauri-only rows in Node, or substitute successful placeholder import for implemented capability evidence.
- **NO-03** Do not write scratch consumers, pnpm store, node_modules, build output or absolute machine paths into the repository or evidence.
- **NO-04** Do not use the focused regression path or a successful command exit as the only oracle; trusted synthetic mutation validation and real VAL-003 must both pass.

## 5. Contract

### CTR-ITEM-01-001

- **Surface：** Package export resolver / clean package consumption
- **输入 / 输出：** `resolveExport(specifier, environment) → PackageExportResolution`；`validateCleanConsumerRecipe → deriveCleanConsumerExecutionPlan → createCleanConsumerReceipt` 以 exact recipe/plan/API/BuildManifest/tarball 五向 identity 生成 build-time receipt
- **稳定错误：** `PACKAGE_EXPORT_UNKNOWN`、`PACKAGE_TARGET_UNSUPPORTED`、`DEEP_IMPORT_FORBIDDEN`、`CLEAN_CONSUMER_RECIPE_INVALID`、`CLEAN_CONSUMER_IDENTITY_MISMATCH`、`CLEAN_CONSUMER_DEPENDENCY_INVALID`、`CLEAN_CONSUMER_IMPORT_SET_INVALID`、`CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`、`CLEAN_CONSUMER_RECEIPT_INVALID`、`CLEAN_CONSUMER_INSTALL_FAILED`、`CLEAN_CONSUMER_TYPECHECK_FAILED`、`CLEAN_CONSUMER_RUNTIME_FAILED`、`CLEAN_CONSUMER_CLEANUP_FAILED`
- **Mock / 消费方：** design-frozen synthetic recipe/mutation 验收测试 + real offline tarball validation；第三方 App、ITEM-27、ITEM-30
- **版本：** recipe schema `2`、plan/receipt schema `1`；删除/改名/target/state/identity 变化按 API schema 2 分类

### CTR-ITEM-01-003

- **Surface：** Package integrity gate
- **输入 / 输出：** `inspectPackage({tarballPath,vendorRegistryPath,dependencyPolicyPath})` 只接受 regular-file 真实 npm gzip tarball、机器可验证 dependency policy 与已登记 vendor refs，返回有界 finding；passed 仅在全部 scanner 运行且零 deny finding
- **稳定错误：** `FORBIDDEN_DEPENDENCY`、`UNREGISTERED_VENDOR`、`SECRET_DETECTED`、`PACKAGE_CONTENT_FORBIDDEN`、`SCANNER_UNAVAILABLE`
- **Mock / 消费方：** clean/contaminated tarball；CI、ITEM-30
- **版本：** report/policy schema `1`；新 deny rule 为 review_required

### CTR-ITEM-01-004

- **Surface：** Build identity / RC staging
- **输入 / 输出：** `createBuildManifest(BuildInput,candidateIdentity)` 绑定 source/toolchain/entrypoint plan/declaration graph/API/integrity/tarball/SBOM digest；同 package version 由 lease fencing
- **稳定错误：** `BUILD_INPUT_INVALID`、`PROVENANCE_INCOMPLETE`、`BUILD_NON_DETERMINISTIC`、`RELEASE_VERSION_CONFLICT`、`STAGING_INCOMPLETE`
- **Mock / 消费方：** deterministic clock/source；release、support
- **版本：** manifest schema `2`；内容寻址

### CTR-ITEM-01-005

- **Surface：** Testing entrypoint policy
- **输入 / 输出：** `@prologue/sdk/testing` 只导出生产 Contract 的显式 test factories 与 capability declarations
- **稳定错误：** `MOCK_CAPABILITY_NOT_CONFIGURED`、`MOCK_CONTRACT_MISMATCH`、`MOCK_SECURITY_CLAIM_FORBIDDEN`
- **Mock / 消费方：** 本身为 test surface；所有 Item 与 clean consumer
- **版本：** 跟随对应 public contract major

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-001` Happy path | 从干净 revision 构建并 pack SDK | 相同 source/toolchain/lock/entrypoint-plan/API/integrity 产生同一 tarball、SBOM 与 BuildManifest schema 2 digest；clean consumer 对 21 target resolution/typecheck，并只执行 `implemented ∩ environment` |
| `BEH-ITEM-01-002` Validation / deny | 未声明 specifier、deep import、不支持 environment，或 `unavailable` 空模块能 import | resolver 返回对应稳定 code；内部文件不成为隐式 API；resolution/import success 不升级 capability truth，unavailable 仍不执行且不计 evidence |
| `BEH-ITEM-01-009` Mock parity | testing 与生产 report 对比 | 缺 method/error/state branch 即失败；额外 Host security claim 同样失败 |
| `BEH-ITEM-01-012` Consumer boundary | ITEM-27/30 或四消费者需要产品-specific export | 请求被拒绝并进入领域/compat Contract review；产品实体不进入 SDK core |

**Exact implementation allowlist（006-A accepted后生效）**

- `examples/clean-consumer/package.json` (`create`)
- `examples/clean-consumer/src/index.ts` (`create`)
- `examples/clean-consumer/tsconfig.json` (`create`)
- `scripts/test-clean-consumer.mjs` (`create`)
- `packages/sdk/test/governance/clean-consumer.test.ts` (`create`)

五文件均current不存在；开工时任一已存在即scope conflict并停止，不覆盖。前三文件是persistent exact example；script同时拥有三pure seam和I/O CLI，但guarded import必须零副作用；test是唯一independent synthetic oracle，只以static-literal import调用三pure seam，不build、不inspect staging、不install、不spawn product CLI。`FX-ITEM-01-006`、WO-006-A staging与所有上游代码/fixture均只读。

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- `scripts/build-sdk-rc.mjs`、`scripts/release-staging.mjs`、`scripts/generate-entrypoints.mjs`、`scripts/generate-api-report.mjs`、`scripts/check-package-integrity.mjs`：WO-007只消费durable staging，不回调或修改producer/inspector
- `packages/sdk/test/fixtures/item-01/**`、package/lock/API baseline、`node_modules`：只读或明确禁止修改；tracked static spec不冒充candidate
- consumer 不得调用 product builder 重建候选、workspace-link、path/git depend、deep import、引用仓内 source、使用 registry fallback、执行 unavailable/Tauri-only entrypoint，或把 package resolution/import success 记录为 implemented capability

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | The package dependency is workspace, path, link, git or a directory rather than the accepted tarball. | Validation fails before install with a stable package-source error and zero repository writes. |
| `CASE-02` | Consumer source imports a private or deep package path. | Static boundary validation rejects the exact specifier before typecheck. |
| `CASE-03` | The offline install, any of 21 resolution/typechecks, or an implemented-and-node public entrypoint fails. | The receipt identifies the failed assertion, records no false success and cleans the external scratch root. |
| `CASE-04` | An unavailable row or host/tauri public entrypoint is encountered in a Node-only harness. | The harness verifies its declared target/declaration resolution, records not_applicable/unavailable, and does not execute or claim runtime capability. |
| `CASE-05` | Recipe, entrypoint plan, API report, BuildManifest or tarball carries a different digest/state/row projection. | CLEAN_CONSUMER_IDENTITY_MISMATCH before install, with zero passed receipt and zero candidate rebuild. |
| `CASE-06` | Scratch cleanup cannot be proven after install, typecheck, runtime failure or crash. | CLEAN_CONSUMER_CLEANUP_FAILED; no absolute path or partial success is retained, and a retry starts from a new mkdtemp root. |

### Definition of Done

- [x] **DOD-01** A persistent exact three-file example is mechanically derived from the accepted schema-2 recipe, installs only the accepted SDK tarball and uses exactly the 21 public package specifiers.
- [x] **DOD-02** The real harness proves all 21 resolution/declaration-typechecks and root-only execution while the independent synthetic contract test proves the pure mechanism and mutations; unavailable/Tauri-only rows remain not_applicable without network or repository contamination.

Final independent review=`ACCEPT`，Blocker/P1/P2=`0/0/0`。Focused `10/10`、strict、architecture、API baseline、docs与scoped diff全绿；fresh external coordinator真实执行builder→consumer，21行resolution/typecheck全过、root 1行执行、20行明确`not_applicable`，consumer scratch与external RC root均确认清理为`ENOENT`。

### 必跑命令

前置accepted后，release/CI coordinator先从WO-006-A builder success取得三个literal值；本WO real gate的唯一argv schema为：

```text
["node","scripts/test-clean-consumer.mjs","--candidate-root","<externalRcRoot>","--candidate-build-id","<buildId>","--candidate-locator-ref","<rcCandidateLocatorRef>"]
```

`cwd=/Users/yijunwang/code/prologue`，timeout 180s，expected exit0；`<...>`只表示coordinator代入本次builder receipt的actual literal，不是environment lookup、shell expansion或可提交placeholder。历史`--fixture FX-ITEM-01-006`永久stale，必须拒绝。

其余direct gates均使用exact argv、expected exit0：

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/governance/clean-consumer.test.ts"]
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","--lib","ES2024","--types","node,vitest","--allowJs","--checkJs","--skipLibCheck","false","scripts/test-clean-consumer.mjs","packages/sdk/test/governance/clean-consumer.test.ts"]
["node","scripts/check-architecture.mjs","--verify-only"]
["node","scripts/generate-api-report.mjs","--verify-baseline"]
["node","scripts/check-docs.mjs"]
```

Focused test必须独立覆盖pure seam happy path、missing/extra/noncanonical/bounds、五向digest/row projection、unavailable execution、deep/dependency deny、alias/freeze/error redaction；它不调用builder/inspector/install/CLI。Real gate独立证明external staging read、offline local-tarball install、21 resolution/typecheck、root-only execution、receipt与consumer cleanup；两者不能互相替代。

## 8. 失败与恢复

- 开始前：唯一BLOCK是WO-006-A尚未`done/accepted`；此前必须停止且不产生实现改动。旧WO-006 accepted或本页design ready都不能替代direct predecessor。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 等待WO-006-A达到`done/accepted`，由设计维护者只把页首执行状态与README/plan/roadmap投影为`ready`；其他内容不机械重签。
2. 确认五个allowlist path仍不存在，并只读取accepted external locator wire、tracked static spec与current package exports；不得调用任何producer/inspector。
3. 先实现三pure seam和独立synthetic test，再实现candidate reader、external offline install和receipt；每一步保持zero repository dynamic output。
4. 由release/CI coordinator提供actual external root/buildId/locatorRef，运行§7全部direct gates；所有external RC/consumer roots最终严格absent。
5. Handoff只报告五文件diff、focused/strict/architecture/API/docs与real gate、21-row/root-only结果、tmp cleanup和未决项；不报告普通source SHA、snapshot、evidence manifest或模型身份。
