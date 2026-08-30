# WO-ITEM-01-012 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-012` |
| 设计修订 | `4`（只纠正 current blocker / queue truth；未改变 public Contract） |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 迁移分类 | `借鉴 + 全新实现`；只借鉴 Adeptify clean package / TestKit→Tauri 切换姿态，七模板矩阵、11-cut、HostSwapReceipt与public-import scanner全新实现；vendor-in=`0` |

## 0. Fresh readiness audit 与解除顺序

本 revision 纠正旧页首的假 `ready`。`WO-ITEM-02-007` 只拥有 source-internal Runtime lifecycle；即使它 accepted，也不会修改 package export、entrypoint plan、API Report、current module registry或领域 public facade，因此不能单独解除本 WO。

当前 blocker 是 public starter Contract 与 Core milestone 边界的显式裁决，不是实现者可在本 allowlist 内补出的代码：

1. `WO-ITEM-01-107` accepted 后，current RC implemented 闭集已是 exact10：root / agent / app-data / function / host/tauri / model / permissions / session / testing / tool；冻结 starter target 仍是 exact11，唯一差项为 `artifact`。`WO-ITEM-01-101/104/105/107` 只证明 current cut 与 CASE-09 `STARTER_ACTIVATION_CUT_MISMATCH`，不构成本页解锁。
2. Requirements 的 Core `KIT-04` 要求六个 starter，但不要求 Artifact；Core Profile 同时把完整 Artifact Module Kit 留在 M9。现有 `CTR-ITEM-01-007` 却让 `flyleaf-shaped-adapter` 与 `multimodal` 启用 / 导入 Artifact，并把七模板并集冻结为 exact11。
3. 因此必须由一骏裁决二选一：A）保留 Artifact 的 M9/full-matrix 归属，把 Core starter Contract 修订为 exact10，并让上述两个 starter 在 Core 通过 AppData / Function / Model / Session / ResultResource 完成同名用户路径，Artifact-enhanced 版本留到 M9；B）把完整 Artifact P0 Module Kit 前移 Core，再由 owner 与 ITEM-01 source-binding/rebuild 串行实现 exact11。禁止用 type-only / empty facade 制造第11个 implemented 入口。
4. 裁决和对应 Contract review 完成后，仍须重新冻结 `FX-ITEM-01-010` closed schema/independent oracle、七模板 public symbols、TestKit factory、WO-ITEM-02-008 revision/VAL/digest join与完整 focused/Host-swap/strict/API/docs argv；满足这些条件前本页继续 `incomplete/blocked`。

解除前，本 WO 唯一可执行判断是 CASE-09：返回 `STARTER_ACTIVATION_CUT_MISMATCH`，且不得创建 scratch、安装 tarball或签发成功 receipt。当前不计 ready buffer。

## 1. 功能与目标

开发者可以从六个明确 starter 或一个 App adapter 模板开始，只依赖已发布 tarball，并在不改 App-owned Contract/Function/Tool 文件的前提下从 deterministic TestKit 切换到 Tauri Host。

**本次交付：** 交付 contract-frozen exact six-starter + one App-adapter matrix、external offline tarball consumer、public boundary validator与绑定 accepted WO-ITEM-02-008 real Host evidence的 deterministic TestKit→Tauri HostSwapReceipt，关闭 Quick AI App primary integration且不伪造生产安全。

## 2. 必要背景与系统边界

可复现 RC 和 capability truth 已建立后，必须用真实 clean workspace 证明 package 可用性、starter 边界和 Host swap，才能把“快速接入”变成可交付能力；旧设计没有冻结七个 template 的 exact matrix，也没有依赖真实 Tauri Host owner，仍会迫使执行者自行发明内容或用 Mock 冒充生产安全。

**系统位置：** 本任务拥有七 template manifest/file truth、跨模板验证器和 HostSwapReceipt；它消费 package/composition contracts与 ITEM-02 real Tauri Host evidence，但不拥有 Runtime、Host、领域实现或任何具体 App DTO。

**上游已冻结事实**

- WO-ITEM-01-006 提供可验证的 clean RC tarball、manifest 与 SBOM。
- current source plan / API governance / RC consumer 已 accepted exact10，且只缺 `artifact` 才能匹配本页仍冻结的 exact11；`WO-ITEM-01-101/104/105/107` 只钉住 current mismatch 和不可伪造 Artifact，不代替待裁决的 starter Contract。
- WO-ITEM-01-011 提供 closed preset、composition plan 与 Host truth。
- WO-ITEM-02-008 提供 accepted real Tauri Host handshake/bridge/security boundary；MemoryHost或fixture不能代替其生产安全 evidence。
- CTR-ITEM-01-001/003/005 与 CTR-ITEM-02-002 定义 exports、package integrity、testing 与真实 Host boundary。

**下游消费者**

- WO-ITEM-01-013 以 starter/package模式为根组合六领域 E2E。
- WO-ITEM-01-014 的 Core gate需要 starter matrix 已通过验收的结果。
- WO-ITEM-27-011 与 WO-ITEM-30-014消费 exact adapter/template能力和 Host swap证据。

**不做**

- 不实现任何领域 repository、Provider、Headless Host 或产品 UI。
- 不把模板目录变成运行时依赖或 workspace package。
- 不以 Mock 成功证明 Tauri sandbox、keychain、network 或 durability。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | starter manifest loader<br>ITEM-01 template tooling | exact starter manifest and clean RC identity → validated preset, environment and public imports | read-only validation before materialization |
| 2 | clean workspace materializer<br>ITEM-01 validation harness | one starter/template and tarball → isolated consumer workspace | all writes occur below an external empty scratch root |
| 3 | public SDK composition<br>ITEM-01/02 contracts | preset, adapter inputs and TestKit or Tauri Host → typed result/state/error plus capability truth | all runtime effects pass through selected Host |
| 4 | host-swap verifier<br>ITEM-01 governance | before/after App-owned file digests and two receipts → parity and unchanged-owner verdict | may replace only adapter/composition wiring in scratch |

## 4. 技术逻辑

### 模块职责

- **RESP-01** Materialize exactly six starter manifests and one App adapter template with the frozen file set and public package imports.
- **RESP-02** Prove clean tarball install, typecheck and execution plus TestKit-to-real-Tauri Host swap with App-owned digests unchanged.
- **RESP-03** Bind the HostSwapReceipt to current accepted WO-ITEM-02-008 evidence while explicitly classifying TestKit security evidence as none.

### 必须实现的机制

- **MECH-01** Validate each prologue.starter.json against a closed schema, exact preset and environment matrix before copying files.
- **MECH-02** Install only the accepted tarball into a newly created external scratch workspace with network disabled.
- **MECH-03** Compute App-owned Contract, Function, Tool and domain file digests before and after Host swap and compare exact sets.
- **MECH-04** Validate every import against the public export manifest and reject raw event, transport, repository and Adeptify paths.
- **MECH-05** Enforce the frozen seven-template code-unit order and exact per-template composition, required-module, public-specifier, file and validation sets from CTR-ITEM-01-007.
- **MECH-06** Recompute composition closure against current capability truth and reject any non-ready required module or environment-inapplicable execution before Runtime effects.
- **MECH-07** Canonicalize App-owned file-set and HostSwapReceipt bytes with the frozen prefixes, deep-copy/deep-freeze outputs and bind the accepted Tauri Host evidence digest.
- **MECH-08** Before materialization, require the accepted BuildManifest/entrypoint plan to contain exactly the frozen 11 implemented starter specifiers and accepted owner source bindings.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| manifest_loaded | schema and package identity valid | materialized | exact file set<br>external empty scratch |
| materialized | install typecheck and run pass | testkit_verified | public imports only<br>network disabled |
| testkit_verified | adapter switched to Tauri Host | host_swap_verified | App-owned digests unchanged<br>security truth may differ |
| manifest_loaded | schema import or package boundary violation | rejected | no success receipt |

### 禁止替代实现

- **NO-01** Do not use workspace, path, git, repository-source or deep-import dependencies in any starter.
- **NO-02** Do not place product DTOs, UI, domain repositories, handlers or Host implementations into the template.
- **NO-03** Do not treat TestKit parity as proof of Tauri security capability.
- **NO-04** Do not infer a starter's composition, files, imports or validation set from its directory name, current source tree or package availability.
- **NO-05** Do not promote an unavailable or empty-resolving subpath to implemented, and do not edit source bindings inside this Work Order to manufacture the required activation cut.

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

### CTR-ITEM-01-005

- **Surface：** Testing entrypoint policy
- **输入 / 输出：** `@prologue/sdk/testing` 只导出生产 Contract 的显式 test factories 与 capability declarations
- **稳定错误：** `MOCK_CAPABILITY_NOT_CONFIGURED`、`MOCK_CONTRACT_MISMATCH`、`MOCK_SECURITY_CLAIM_FORBIDDEN`
- **Mock / 消费方：** 本身为 test surface；所有 Item 与 clean consumer
- **版本：** 跟随对应 public contract major

### CTR-ITEM-01-006

- **Surface：** capability preset / module-registry-bound truth receipt
- **输入 / 输出：** closed preset + exact override + internal owner-authored module registry → deterministic dependency-closed composition plan；accepted Host handshake 后返回 full requested/effective/unavailable/disabled truth、readiness 与 exact digests
- **稳定错误：** `CAPABILITY_PRESET_UNKNOWN`、`CAPABILITY_MODULE_UNKNOWN`、`CAPABILITY_OVERRIDE_CONFLICT`、`CAPABILITY_REGISTRY_INVALID`、`CAPABILITY_PLAN_INVALID`、`RUNTIME_CAPABILITY_UNAVAILABLE`、`CAPABILITY_TRUTH_INVALID`
- **Mock / 消费方：** contract-frozen resolver/registry/Host matrix + mutation 验收测试；ITEM-02/27/30、所有 starter
- **版本：** preset/registry/plan/truth schema 1；baseline、module set/dependency、digest 或 availability 语义变化需 API/behavior/security review

### CTR-ITEM-01-007

- **Surface：** starter matrix / App adapter boundary
- **输入 / 输出：** accepted exact 11-specifier activation cut + six `AiAppStarterManifest` + one `AppAdapterTemplateManifest`、tarball/capability truth/real Tauri evidence、App-owned file digests → clean matrix + frozen `HostSwapReceipt`
- **稳定错误：** `STARTER_ACTIVATION_CUT_MISMATCH`、`STARTER_MANIFEST_INVALID`、`STARTER_PACKAGE_BOUNDARY_INVALID`、`STARTER_CAPABILITY_MISMATCH`、`STARTER_ENVIRONMENT_MISMATCH`、`ADAPTER_BOUNDARY_VIOLATION`、`HOST_SECURITY_EVIDENCE_INVALID`、`HOST_SWAP_PARITY_FAILED`
- **Mock / 消费方：** contract-frozen activation/template/Host-swap mutation 验收测试；new App/AC-24、ITEM-27/30；schema 1
- **版本：** matrix/manifest/receipt schema 1；template files project-owned；activation/composition/specifier/file/security/digest变化须 API/security review

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-001` Happy path | 从干净 revision 构建并 pack SDK | 相同 source/toolchain/lock/entrypoint-plan/API/integrity 产生同一 tarball、SBOM 与 BuildManifest schema 2 digest；clean consumer 对 21 target resolution/typecheck，并只执行 `implemented ∩ environment` |
| `BEH-ITEM-01-002` Validation / deny | 未声明 specifier、deep import、不支持 environment，或 `unavailable` 空模块能 import | resolver 返回对应稳定 code；内部文件不成为隐式 API；resolution/import success 不升级 capability truth，unavailable 仍不执行且不计 evidence |
| `BEH-ITEM-01-003` Validation / deny | 真实 npm gzip tarball 含 `@adeptify/*`、policy 外或非 exact dependency、path/git/url/workspace/link dep、未登记 vendor、synthetic secret、产品 UI，或 archive 使用越界 path/link/device/重复 entry/非法 PAX/超限解压 | integrity fail-closed；结构/reader/policy 不可信返回 `SCANNER_UNAVAILABLE`，内容 deny 返回稳定 finding；finding 只有 rule/relative ref/digest |
| `BEH-ITEM-01-009` Mock parity | testing 与生产 report 对比 | 缺 method/error/state branch 即失败；额外 Host security claim 同样失败 |
| `BEH-ITEM-01-012` Consumer boundary | ITEM-27/30 或四消费者需要产品-specific export | 请求被拒绝并进入领域/compat Contract review；产品实体不进入 SDK core |
| `BEH-ITEM-01-013` Preset / registry / Host truth | `model_only`、`finite_ai_workflow`、`local_agent` 在 exact owner-authored 15-module registry、override/dependency closure 与 complete/missing/disabled Host matrix 解析 | baseline/requested/disabled 与 required/optional Host requests按冻结算法 byte-stable；truth 恰好分区 15 modules；descriptor unavailable 或 required Host capability missing 时 receipt ready=0、Runtime attach/effect=0；optional missing 只报告；input permutation digest不变；registry digest/unknown/duplicate/cycle/conflict/plan mismatch fail before partial output；preset 不扩大 Policy、module owner 或 Host truth |
| `BEH-ITEM-01-014` Quick App / Host swap | exact seven-template matrix 在 accepted tarball 外部 scratch 验证；`minimal-model`/`finite-workflow` 先用 deterministic TestKit，再绑定 accepted `WO-ITEM-02-008` real Tauri Host evidence | RC source plan必须恰好包含裁决后重新冻结的 activation cut且无 required unavailable；裁决前，current exact10 对现有 exact11 target 稳定拒绝。七 template identity/file/composition/module/specifier/validation exact-set byte-stable；offline install、typecheck 与适用环境执行通过；model/finite typed result/state/error projection相同且 App-owned file set/digest不变；TestKit security class=`none`，Tauri class=`real_host`并绑定 exact accepted manifest digest；其余 starter不伪造 Host swap；extra/missing file、workspace/path/git/deep/raw/Adeptify import、required module unavailable、environment mismatch或无真实Host evidence均 stable fail且零 production-security claim |

**允许修改**

- `packages/sdk/test/fixtures/item-01/starter-matrix-v1.json` (create_or_modify)
- `packages/sdk/test/governance/starter-matrix.test.ts` (create_or_modify)
- `scripts/test-host-swap.mjs` (create_or_modify)
- `scripts/test-starter-matrix.mjs` (create_or_modify)
- `templates/ai-app/finite-workflow/package.json` (create_or_modify)
- `templates/ai-app/finite-workflow/prologue.starter.json` (create_or_modify)
- `templates/ai-app/finite-workflow/src/main.ts` (create_or_modify)
- `templates/ai-app/finite-workflow/tsconfig.json` (create_or_modify)
- `templates/ai-app/flyleaf-shaped-adapter/package.json` (create_or_modify)
- `templates/ai-app/flyleaf-shaped-adapter/prologue.starter.json` (create_or_modify)
- `templates/ai-app/flyleaf-shaped-adapter/src/main.ts` (create_or_modify)
- `templates/ai-app/flyleaf-shaped-adapter/tsconfig.json` (create_or_modify)
- `templates/ai-app/local-agent/package.json` (create_or_modify)
- `templates/ai-app/local-agent/prologue.starter.json` (create_or_modify)
- `templates/ai-app/local-agent/src/main.ts` (create_or_modify)
- `templates/ai-app/local-agent/tsconfig.json` (create_or_modify)
- `templates/ai-app/local-first-data/package.json` (create_or_modify)
- `templates/ai-app/local-first-data/prologue.starter.json` (create_or_modify)
- `templates/ai-app/local-first-data/src/main.ts` (create_or_modify)
- `templates/ai-app/local-first-data/tsconfig.json` (create_or_modify)
- `templates/ai-app/minimal-model/package.json` (create_or_modify)
- `templates/ai-app/minimal-model/prologue.starter.json` (create_or_modify)
- `templates/ai-app/minimal-model/src/main.ts` (create_or_modify)
- `templates/ai-app/minimal-model/tsconfig.json` (create_or_modify)
- `templates/ai-app/multimodal/package.json` (create_or_modify)
- `templates/ai-app/multimodal/prologue.starter.json` (create_or_modify)
- `templates/ai-app/multimodal/src/main.ts` (create_or_modify)
- `templates/ai-app/multimodal/tsconfig.json` (create_or_modify)
- `templates/app-adapter/package.json` (create_or_modify)
- `templates/app-adapter/prologue.starter.json` (create_or_modify)
- `templates/app-adapter/src/index.ts` (create_or_modify)
- `templates/app-adapter/tsconfig.json` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- template不含产品DTO；App domain/UI不import raw event/transport/repository；Host swap不改App-owned files；不把Mock安全当Tauri证据

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | A starter adds an undeclared file or omits one exact manifest file. | Reject with STARTER_MANIFEST_INVALID before install. |
| `CASE-02` | A package dependency uses workspace, path, git or a deep import. | Reject package boundary even if local execution succeeds. |
| `CASE-03` | Required Host capability is unavailable for the declared starter. | Return STARTER_CAPABILITY_MISMATCH and no ready result. |
| `CASE-04` | Host swap changes any App-owned Contract, Function, Tool or domain file. | Reject with HOST_SWAP_PARITY_FAILED and list only relative refs/digests. |
| `CASE-05` | Tauri-only entrypoint is executed in Node or Mock claims Tauri security. | Fail with explicit environment/security mismatch. |
| `CASE-06` | A starter manifest has a valid ID but a preset, enable set, module set, specifier set or validation copied from another starter. | Reject STARTER_MANIFEST_INVALID before materialization; directory identity is not enough. |
| `CASE-07` | The Tauri projection uses a fixture, MemoryHost, non-accepted or wrong-revision WO-ITEM-02-008 manifest. | Reject HOST_SECURITY_EVIDENCE_INVALID and emit no real_host claim. |
| `CASE-08` | Equivalent manifest/file maps are permuted or caller mutates inputs/outputs after receipt creation. | Canonical manifest/file-set/receipt bytes remain identical and returned nested values remain non-aliased and frozen. |
| `CASE-09` | The accepted RC implemented set does not equal the currently frozen target（current exact10 vs existing exact11；only artifact absent）. | Reject STARTER_ACTIVATION_CUT_MISMATCH before creating scratch, installing the tarball or writing a success receipt. `WO-ITEM-01-101/104/105/107` pin current truth; none unlock this page or decide the future target. |

### Definition of Done

- [ ] **DOD-01** All six starters and the App adapter have exactly the frozen files, schema, public imports and package-only dependency.
- [ ] **DOD-02** Model and finite starter paths run with TestKit and accepted real Tauri Host while App-owned digests remain unchanged, projections remain identical and security/capability truth remains honest.

### 必跑命令

- **VAL-ITEM-01-006** `node scripts/test-starter-matrix.mjs --fixture FX-ITEM-01-010` (cwd `.`, timeout 900s, exit 0)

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
