# WO-ITEM-01-010 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-010` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M8` |

## 1. 功能与目标

第一次使用 Prologue 的开发者能按一条已执行验证的路径安装 tarball、选择 Node 或 Tauri 环境，只使用 current source plan 标记 implemented 的公开能力，并理解 unavailable、additive/breaking 与 release 规则。

**本次交付：** 写 docs/getting-started.md、docs/versioning.md；owner ITEM-01

## 2. 必要背景与系统边界

package、两类 consumer example 和 CI/release gate 都有确定文件与命令后，文档才能描述事实而不是提前承诺尚未验证的能力。

**系统位置：** 这两篇文档是公开 package 与消费者之间的人读入口，只投影 current public surface、示例和发布规则，不拥有产品需求、Contract、version state 或 migration truth。

**上游已冻结事实**

- WO-ITEM-01-003 accepted deep-import/architecture deny rules。
- WO-ITEM-01-007提供source-plan-bound Node clean consumer；WO-ITEM-01-008提供public-package-only Tauri thin示例、npm内NativeBundle、Cargo.lock与real Host evidence边界。
- WO-ITEM-01-009 将提供实际 required checks、breaking gate 与 release authorization 边界。

**下游消费者**

- 没有 Work Order 直接依赖这两篇文档；后续 consumer 和 template 可链接它们，但不能把文档当成机器 Contract。

**不做**

- 不维护第二份 API inventory、requirements、版本状态或迁移矩阵。
- 不承诺尚无 已通过验收的结果 的 Provider、Host、安全、Agent 或五域能力。
- 不复制 Adeptify/CodePilot 文档正文或把旧产品 import 写成推荐路径。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | getting-started reader path<br>ITEM-01 documentation | environment choice and accepted package identity → exact copy/install/import/validate steps | documentation performs no runtime or install side effect |
| 2 | executable example<br>WO-ITEM-01-007/008 | documented command and public specifier → clean consumer or Tauri validation receipt | real effects remain in external validation scratch |
| 3 | versioning/release policy<br>ITEM-01 gates | API compatibility and release evidence → additive/breaking/rejected explanation | docs cannot change baseline or release state |

## 4. 技术逻辑

### 模块职责

- **RESP-01** getting-started.md provides one shortest verified path per supported environment and links to canonical sources for details.
- **RESP-02** versioning.md explains package SemVer, API compatibility, evidence and release authorization without owning current version state.

### 必须实现的机制

- **MECH-01** getting-started.md uses the exact ordered sections `Evidence vocabulary`、`Package installation`、`Node clean consumer`、`Tauri thin shell`、`Public import boundary`、`Current limitations`; it links every Node/Tauri example file, uses the accepted file tarball and frozen offline commands, distinguishes package resolution from current source-plan capability state, and documents the sole Rust path as the installed npm package native/prologue-host-tauri plus Cargo --locked --offline.
- **MECH-02** The guide defines the closed evidence vocabulary `accepted-production | accepted-package-example | testkit-only | planned | unsupported`; every `Capability:` record carries `<!-- evidence:<level>; source:<canonical-ref> -->`. Tauri package install/typecheck/Cargo compile is accepted-package-example, while real_tauri_host security is accepted-production only when sourced from accepted WO-ITEM-02-008/012; Tauri-in-Node remains unsupported.
- **MECH-03** versioning.md contains the exact matrix `additive+minor→compatible`、`additive+patch→review_required`、`breaking-declared+major→breaking`、`breaking-undeclared+patch/minor→BREAKING_CHANGE_UNDECLARED`; it names the four exact CI checks and the machine record `event=workflow_dispatch; input=buildId; environment=prologue-release; approval=required; lease=required; publish=out-of-scope`.

### 禁止替代实现

- **NO-01** Do not deep import, use workspace/path/git dependencies or tell readers to reference repository source.
- **NO-02** Do not duplicate API inventories, requirement tables, migration matrices, release status or 已通过验收的结果 lists.
- **NO-03** Do not copy external product documentation or promise unimplemented capability, security or compatibility.

## 5. Contract

### CTR-ITEM-01-001

- **Surface：** Package export resolver / clean package consumption
- **输入 / 输出：** `resolveExport(specifier, environment) → PackageExportResolution`；`validateCleanConsumerRecipe → deriveCleanConsumerExecutionPlan → createCleanConsumerReceipt` 以 exact recipe/plan/API/BuildManifest/tarball 四向 identity 生成 build-time receipt
- **稳定错误：** `PACKAGE_EXPORT_UNKNOWN`、`PACKAGE_TARGET_UNSUPPORTED`、`DEEP_IMPORT_FORBIDDEN`、`CLEAN_CONSUMER_RECIPE_INVALID`、`CLEAN_CONSUMER_IDENTITY_MISMATCH`、`CLEAN_CONSUMER_DEPENDENCY_INVALID`、`CLEAN_CONSUMER_IMPORT_SET_INVALID`、`CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`、`CLEAN_CONSUMER_RECEIPT_INVALID`、`CLEAN_CONSUMER_INSTALL_FAILED`、`CLEAN_CONSUMER_TYPECHECK_FAILED`、`CLEAN_CONSUMER_RUNTIME_FAILED`、`CLEAN_CONSUMER_CLEANUP_FAILED`
- **Mock / 消费方：** design-frozen synthetic recipe/mutation 验收测试 + real offline tarball validation；第三方 App、ITEM-27、ITEM-30
- **版本：** recipe schema `2`、plan/receipt schema `1`；删除/改名/target/state/identity 变化按 API schema 2 分类

### CTR-ITEM-01-002

- **Surface：** API compatibility gate
- **输入 / 输出：** `generateApiSurface(entrypointPlan, declarationRoot) → ApiSurfaceReport` 必须绑定 exact 21-entry plan 与完整 emitted declaration graph；`compareApi` 返回稳定排序 `ApiCompatibilityReport`
- **稳定错误：** `API_REPORT_INVALID`、`API_BASELINE_MISSING`、`BREAKING_CHANGE_UNDECLARED`
- **Mock / 消费方：** additive/breaking/entrypoint-state reports；CI/release owner
- **版本：** gate/report schema `2`；entrypoint state、target 或分类规则改变升 major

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

### CTR-ITEM-01-012

- **Surface：** Tauri thin public-package composition / native bundle + ACL conformance
- **输入 / 输出：** `validateTauriThinSpec → deriveTauriThinConformancePlan → createTauriThinReceipt`把同一accepted RC的implemented`@prologue/sdk/host/tauri`、native workspace/lock+三crate+plugin build/permission bundle、六文件+Cargo.lock+`prologue-host:default`示例与accepted ITEM-02 Host/Clock evidence绑定；JS只typecheck，Rust以installed npm package内固定path dependency做locked/offline metadata+check
- **稳定错误：** `TAURI_THIN_SPEC_INVALID`、`TAURI_THIN_DEPENDENCY_INVALID`、`TAURI_THIN_PACKAGE_IDENTITY_MISMATCH`、`TAURI_THIN_HOST_SURFACE_INVALID`、`TAURI_THIN_NATIVE_BUNDLE_INVALID`、`TAURI_THIN_SECURITY_EVIDENCE_INVALID`、`TAURI_THIN_BUILD_UNAVAILABLE`、`TAURI_THIN_BUILD_FAILED`、`TAURI_THIN_TIMEOUT`、`TAURI_THIN_CANCELLED`、`TAURI_THIN_RECEIPT_INVALID`、`TAURI_THIN_CLEANUP_FAILED`
- **Mock / 消费方：** design-frozen pure/mutation 验收测试 + real external npm install/Cargo locked-offline validation + accepted WO-ITEM-02-008/012 evidence；AC-6/KIT-04、desktop consumers
- **版本：** spec/native-manifest/plan/receipt schema`1`；public export、native workspace/file/permission set/path、Cargo lock、Host security evidence或environment matrix变化须package+Host security review

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-001` Happy path | 从干净 revision 构建并 pack SDK | 相同 source/toolchain/lock/entrypoint-plan/API/integrity 产生同一 tarball、SBOM 与 BuildManifest schema 2 digest；clean consumer 对 21 target resolution/typecheck，并只执行 `implemented ∩ environment` |
| `BEH-ITEM-01-002` Validation / deny | 未声明 specifier、deep import、不支持 environment，或 `unavailable` 空模块能 import | resolver 返回对应稳定 code；内部文件不成为隐式 API；resolution/import success 不升级 capability truth，unavailable 仍不执行且不计 evidence |
| `BEH-ITEM-01-009` Mock parity | testing 与生产 report 对比 | 缺 method/error/state branch 即失败；额外 Host security claim 同样失败 |
| `BEH-ITEM-01-012` Consumer boundary | ITEM-27/30 或四消费者需要产品-specific export | 请求被拒绝并进入领域/compat Contract review；产品实体不进入 SDK core |
| `BEH-ITEM-01-019` Tauri thin package consumer / native Host+ACL boundary | Tauri-capable RC cut把implemented `@prologue/sdk/host/tauri`与accepted ITEM-02 native workspace/lock、三crate production tree、plugin build/permission files放入同一npm tarball；thin example从外部空root离线安装，显式只授权`prologue-host:default`，JS public declaration typecheck，Rust经installed-package固定path执行locked/offline metadata+check，并引用current accepted Host/Clock evidence | exact package/plan/API/native/ACL/Host-evidence identity时产生byte-stable receipt：JS只暴露`createTauriHost`且runtime=`not_applicable`，Rust只安装`prologue_host_tauri::init()`与one permission，security=`real_tauri_host`；root-only/空host entry、repository crate/workspace/git/替代path、漏/多/native或permission digest drift、wildcard/core/fs/shell/network permission、旧/Mock/shape/focused-test-only results、lock drift、build unavailable/fail/timeout/cancel或cleanup不明均stable fail且零passed/security claim；重试必须新scratch，失败不改tarball/Host source/SSOT |

**允许修改**

- `docs/getting-started.md` (create_or_modify)
- `docs/versioning.md` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 不改 docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md；不承诺未实现 capability；不复制 Adeptify 文档正文；不把Cargo compile或package example写成真实Host安全证据

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | A documented specifier is absent from the export manifest or is Tauri-only in Node. | The independent docs oracle rejects the snippet with its exact environment mismatch. |
| `CASE-02` | A section claims production security from TestKit, Cargo compile, package example or a planned Work Order. | The claim is rejected until it cites accepted WO-ITEM-02-008/012 production evidence or is relabeled accurately. |
| `CASE-03` | A link or command targets a superseded revision, missing path or mutable latest version. | Documentation validation fails and does not silently redirect to a different fact. |
| `CASE-04` | Versioning prose permits an undeclared breaking change or skips release approval. | Static policy comparison rejects the contradiction with Contract error semantics. |

### Definition of Done

- [ ] **DOD-01** A new user can follow one Node or Tauri path whose commands, imports and results match current executable examples.
- [ ] **DOD-02** Versioning documentation exactly reflects API compatibility and release gates without duplicating mutable status or inventory facts.

### 必跑命令

- **VAL-ITEM-01-003** `node scripts/test-clean-consumer.mjs --fixture FX-ITEM-01-006` (cwd `.`, timeout 180s, exit 0)
- **VAL-ITEM-01-004** `node scripts/test-tauri-thin.mjs --fixture FX-ITEM-01-007` (cwd `.`, timeout 600s, exit 0)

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
