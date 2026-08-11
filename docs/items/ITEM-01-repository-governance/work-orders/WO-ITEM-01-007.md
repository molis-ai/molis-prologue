# WO-ITEM-01-007 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-007` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M8` |

## 1. 功能与目标

SDK 使用者能复制一个长期保留的最小示例，在不引用 Prologue 仓库源码的空项目中安装已验收 tarball、完成类型检查并运行 Node 入口。

**本次交付：** 交付 source-plan-bound clean consumer：以 schema-2 recipe 和三条同步 pure seam先闭合五向 candidate identity/21-row execution plan，再只从 accepted RC tarball离线安装、逐 target resolution/declaration-typecheck、只执行 implemented∩node，并生成不冒充 capability 的 CleanConsumerReceipt。

## 2. 必要背景与系统边界

历史 WO-ITEM-01-006/旧 contract test 曾在没有 source-plan truth 时执行20个Node target，错误地把可解析空模块接近于能力。current 006 将产出同一 candidate 的 BuildManifest/API/EntrypointPlan-bound schema-2 recipe；007 必须先用 pure seams机械派生root-only execution matrix，再由真实离线安装证明，不允许执行者猜 readiness。

**系统位置：** 它位于发布产物与真实 App adapter 之间，只消费 accepted RC tarball，不拥有 SDK 构建、公开 API、Host/Tauri runtime 或发布状态机。

**上游已冻结事实**

- WO-ITEM-01-006 current revision 是唯一直接前置且仍 pending；旧 r22 manifest 仅是历史实现证据，不能供本 revision 安装或验收。
- 当前 worktree 的 FX-ITEM-01-006 仍是 schema 1、sha256:912dc837a7d04805caadc9d03a70a6c272f0111de65c5566c1e594f953559a14；它不满足 CleanConsumerRecipe/2，所以当前 WO 仍不可执行。现有设计只证明目标机制无歧义；006产出schema2 fixture后必须机械重签007并由获得当前scope授权的维护者重新评审。
- 当前 source plan 是 root implemented + 20 unavailable。所有 21 target 可做 resolution/declaration typecheck，但 Node runtime exact execution set 只有 root；host/tauri 与其余 unavailable 都是 not_applicable/unavailable。
- 公开入口、candidate identity 和 package truth 以 CTR-ITEM-01-001/003/004/005 的当前 frozen digest 为准；contract test suite只使用synthetic输入验证三pure seam，不调用buildSdkRc或替代真实install。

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
| 1 | validateCleanConsumerRecipe<br>ITEM-01 | FX-ITEM-01-006 canonical bytes → deep-frozen CleanConsumerRecipe/2 | pure; zero I/O |
| 2 | deriveCleanConsumerExecutionPlan<br>ITEM-01 | validated recipe + exact EntrypointPlan/API report/BuildManifest digests → 21-row identity-bound plan; current execution set=root | pure; fails before install |
| 3 | scripts/test-clean-consumer CLI<br>ITEM-01 | accepted tarball + frozen plan + exact three example files → 21 observed resolution/typecheck/execution rows | OS mkdtemp external root; fixed offline pnpm install; no builder/network/workspace |
| 4 | createCleanConsumerReceipt<br>ITEM-01 | frozen plan + exact observed rows + opaque scratch ref + cleanup state → canonical deep-frozen CleanConsumerReceipt/1 | pure; CLI writes only test result |
| 5 | trusted clean-consumer contract test<br>governance/design authority | synthetic schema-2 candidate matrix + actual candidate/fixture/example → eight assertion/mutation result | never builds or installs; independent mechanism proof after real VAL-003 |

## 4. 技术逻辑

### 模块职责

- **RESP-01** The example owns only package metadata, TypeScript config and public-import consumer code.
- **RESP-02** The focused regression CLI owns fixed artifact reads, external install/execute and receipt write; the independent contract test owns independent pure-seam/mutation acceptance and never calls the product builder or install path.

### 必须实现的机制

- **MECH-01** Validate canonical closed CleanConsumerRecipe/2 with exact candidate/dependency/three-file/21-entry keys and digest, then reconcile recipe, EntrypointPlan/1, ApiSurfaceReport/2, BuildManifest/2 and tarball identity before any repository or scratch write.
- **MECH-02** deriveCleanConsumerExecutionPlan resolves the exact 21-row state/environment/target/declaration/member projection, requires resolution and declaration typecheck for every row, but sets execution=passed iff state=implemented and environment includes node; current exact execution set is only root.
- **MECH-03** Materialize the recipe's exact package.json/src/index.ts/tsconfig.json, then install only the accepted local tarball with fixed corepack pnpm offline argv and a scratch-local empty store; reject workspace/path/git/link/range/url/registry fallback, deep/private/Adeptify imports and repository source access before install.
- **MECH-04** Expose exactly validateCleanConsumerRecipe, deriveCleanConsumerExecutionPlan and createCleanConsumerReceipt as synchronous pure deep-copy/deep-freeze seams; CLI does not duplicate their rules and guarded module import causes no execution side effect.
- **MECH-05** Create one canonical receipt from exactly 21 unique observed rows: every resolution/typecheck passed, execution equals the frozen plan, unavailable remains not_applicable/unavailable, scratchRef is opaque and cleanup=completed.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| precondition_pending | current accepted 006 manifest, canonical schema-2 recipe, plan, API report, BuildManifest and tarball five-way identities all match | ready_to_consume | exactly 21 unique target rows<br>current M1 plan has one implemented root and twenty unavailable rows<br>three synchronous pure seams are importable without CLI side effects<br>no example or scratch write has occurred before identity validation |
| precondition_pending | predecessor, recipe schema/digest, plan state or candidate identity differs | blocked | zero passed receipt<br>zero repository or external install side effect<br>requires predecessor acceptance and Work Order update |
| ready_to_consume | offline install plus resolution/typecheck/execution matrix completes | receipted | all 21 rows resolution=passed and declarationTypecheck=passed<br>execution passed exactly for implemented-and-node rows<br>unavailable/tauri-only rows are not_applicable and never capability evidence<br>external scratch cleanup completed |

### 禁止替代实现

- **NO-01** Do not call buildSdkRc or otherwise rebuild the candidate; do not install @prologue/sdk from a workspace, directory, symlink, git URL, registry fallback or repository source path.
- **NO-02** Do not deep import dist files, skip an implemented Node entry, execute unavailable/Tauri-only rows in Node, or substitute successful placeholder import for implemented capability evidence.
- **NO-03** Do not write scratch consumers, pnpm store, node_modules, build output or absolute machine paths into the repository or evidence.
- **NO-04** Do not use the focused regression path or a successful command exit as the only oracle; trusted synthetic mutation validation and real VAL-003 must both pass.

## 5. Contract

### CTR-ITEM-01-001

- **Surface：** Package export resolver / clean package consumption
- **输入 / 输出：** `resolveExport(specifier, environment) → PackageExportResolution`；`validateCleanConsumerRecipe → deriveCleanConsumerExecutionPlan → createCleanConsumerReceipt` 以 exact recipe/plan/API/BuildManifest/tarball 四向 identity 生成 build-time receipt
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

**允许修改**

- `examples/clean-consumer/package.json` (create_or_modify)
- `examples/clean-consumer/src/index.ts` (create_or_modify)
- `examples/clean-consumer/tsconfig.json` (create_or_modify)
- `scripts/test-clean-consumer.mjs` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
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

- [ ] **DOD-01** A persistent exact three-file example is mechanically derived from the accepted schema-2 recipe, installs only the accepted SDK tarball and uses exactly the 21 public package specifiers.
- [ ] **DOD-02** The real harness proves all 21 resolution/declaration-typechecks and root-only execution while the independent synthetic contract test proves the pure mechanism and mutations; unavailable/Tauri-only rows remain not_applicable without network or repository contamination.

### 必跑命令

- **VAL-ITEM-01-003** `node scripts/test-clean-consumer.mjs --fixture FX-ITEM-01-006` (cwd `.`, timeout 180s, exit 0)

## 8. 失败与恢复

- 开始前：确认前置任务、输入文件和允许修改范围；不满足时停止，不产生产品改动。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 先确认本页顶部 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认前置 Work Order 和本任务声明的输入已完成。
3. 只修改“允许修改”清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
5. 输出改动摘要、命令结果和未决项；通过代码审查后更新任务状态。
