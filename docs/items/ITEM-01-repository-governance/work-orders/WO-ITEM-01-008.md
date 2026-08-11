# WO-ITEM-01-008 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-008` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M8` |

## 1. 功能与目标

SDK 使用者只拿一个已验收 npm tarball，就能复制无产品 UI 的最薄 Tauri 壳：TypeScript 只消费公开 createTauriHost，Rust 只安装包内原生 plugin，真实本机权力仍留在 Host。

**本次交付：** 交付public-package-only Tauri thin conformance：把accepted Tauri-capable RC的implemented host surface、native workspace/lock+三crate+plugin permission bundle、六文件最小ACL示例与current accepted ITEM-02 Host/Clock evidence绑定；只在外部空scratch离线install/typecheck/locked Cargo compile，绝不把compile冒充真实Host安全。

## 2. 必要背景与系统边界

原设计没有定义 npm 消费者如何取得 prologue-host-tauri Rust crate，弱执行模型只能在仓库 path dependency、复制源码或假 Host之间猜。现在冻结 Tauri-capable RC：ITEM-01 从 accepted ITEM-02 outputs生成包内 NativeBundleManifest/1与三crate树，再由本任务以Cargo.lock和独立contract test证明public-package-only组合。

**系统位置：** 该任务是 package composition conformance owner，位于 App-owned thin shell、@prologue/sdk/host/tauri public facade 与 ITEM-02 Rust plugin之间；它不拥有Host handler、Runtime domain、安全实现或产品界面。

**上游已冻结事实**

- WO-ITEM-01-006 只有在current accepted cut中host/tauri=implemented、API member exact为createTauriHost、tarball含NativeBundleManifest/1与三crate exact tree时才是本任务可消费的artifact predecessor。
- CTR-ITEM-01-012 冻结npm内native bundle、installed-package唯一Cargo path、五文件+Cargo.lock、pure seam与receipt算法；CTR-ITEM-01-001/003/004继续拥有export、integrity与build identity。
- D-02/D-06 冻结 Tauri 为 P0 Host、Headless 为后续能力，且 Mock 不能提供生产安全证明。
- WO-ITEM-02-008 直接提供 Host handshake、15-command Rust/Tauri adapter、typed wire、createTauriHost与三crate source digests；WO-ITEM-02-012直接绑定同一008 evidence并完成Host-derived Clock/MemoryHost parity。两者都是本Work Order的直接security predecessor。

**下游消费者**

- WO-ITEM-01-010 只在 Tauri 壳真实构建并保留安全边界后，才能把安装和环境限制写入 getting-started。

**不做**

- 不实现 Headless Host、Provider、Agent、产品路由或 UI。
- 不把 Rust command 名、Tauri raw event 或可读 secret 暴露为 SDK public API。
- 不把测试替身、static shape、Cargo compile或fixture成功写成Keychain、sandbox、网络或crash recovery证据。
- 不从仓库crates建立path/workspace dependency，不复制或修改ITEM-02 source，也不在Node中执行Tauri-only JS。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | Tauri thin pure preflight<br>ITEM-01 scripts/test-tauri-thin.mjs | TauriThinSpec plus exact package/API/native/predecessor projections → deep-frozen TauriThinConformancePlan or stable fail-closed code | synchronous no-I/O seam; failure creates no scratch or passed receipt |
| 2 | External public-package harness<br>ITEM-01 validation CLI | accepted npm tarball plus exact six-file example including Tauri v2 capability JSON → offline node_modules and isolated JS/Rust build workspace | only OS mkdtemp scratch; no worktree cache, registry or source mutation |
| 3 | Tauri thin-shell TypeScript entry<br>ITEM-01 example | installed @prologue/sdk/host/tauri declaration → typed createTauriHost instance shape | declaration typecheck only; no Node execution of Tauri-only code |
| 4 | Tauri thin Rust library<br>ITEM-01 example | installed npm package native/prologue-host-tauri path → builder.plugin(prologue_host_tauri::init()) compile result | cargo metadata/check --locked --offline; no copied handler or repository crate path |
| 5 | Real Host/Clock evidence join<br>ITEM-02 accepted WO-008/012 | same native source evidence identity used by the npm bundle → real_tauri_host security classification | read-only evidence join; compile/fixture cannot manufacture this classification |
| 6 | TauriThinReceipt and cleanup<br>ITEM-01 validation CLI | plan plus JS/Cargo observed results and opaque scratch ref → canonical bounded receipt | receipt only after cleanup=completed; absolute paths/stdout/source/secret omitted |

## 4. 技术逻辑

### 模块职责

- **RESP-01** The TypeScript example owns only the exact public createTauriHost wiring; it does not execute Tauri code in Node or expose raw invoke, command, path, secret or product state.
- **RESP-02** The Rust example owns only configure(builder) and installs prologue_host_tauri::init from the installed npm package native path; it does not own or copy Host implementation.
- **RESP-03** The validation script owns three synchronous pure seams and external harness orchestration; pure planning is separate from filesystem/process side effects.

### 必须实现的机制

- **MECH-01** Validate one canonical TauriThinSpec/1 and exact six-file example set, including offline-generated Cargo.lock and capabilities/default.json granting only prologue-host:default, before creating scratch.
- **MECH-02** Cross-check BuildManifest, API report, EntrypointPlan and tarball; require host/tauri implemented/[tauri] with exactly one createTauriHost member.
- **MECH-03** Independently project accepted WO-ITEM-02-008 workspace Cargo.toml/lock and three production crate roots, including plugin build.rs and permissions/default.toml, then compare NativeBundleManifest/tree/tarball digests exactly.
- **MECH-04** Require current verified WO-ITEM-02-008 and WO-ITEM-02-012 manifests with 无未决问题 and an exact 012-to-008 evidence identity link.
- **MECH-05** Install only the accepted file tarball in a new external scratch, declaration-typecheck JS, then run cargo metadata/check --locked --offline against ../node_modules/@prologue/sdk/native/prologue-host-tauri.
- **MECH-06** Create a canonical receipt only when all pure, package, compile, evidence and cleanup gates pass; preserve distinct unavailable/fail/timeout/cancel/cleanup codes.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| prepared | pure package/native/evidence plan passes | planned | no scratch or repository output exists<br>all accepted predecessor identities are exact and current |
| planned | offline install, JS typecheck and locked Cargo checks pass | verified | exact tarball/native/evidence digests remain unchanged<br>security classification still comes only from accepted ITEM-02 evidence |
| verified | cleanup completed and receipt digest revalidates | tests_passed | scratch reference is opaque<br>no node_modules, Cargo target/cache or absolute path persists |
| prepared_or_planned_or_verified | identity/build/evidence failure, timeout, cancellation or uncertain cleanup | failed | no success receipt is emitted<br>external scratch is removed or quarantined |

### 禁止替代实现

- **NO-01** Do not use repository crate/workspace/git/symlink/deep import/source dependency; the sole path exception is the frozen installed npm package native path.
- **NO-02** Do not execute the Tauri-only JS target in Node or replace its declaration typecheck with namespace import success.
- **NO-03** Do not treat fixture, mock, static shape, Cargo metadata/check or focused-test-only results as real Host security evidence.
- **NO-04** Do not copy, rewrite, discover by glob or add ITEM-02 crate files, handlers, wire codecs, storage/keychain state or command IDs.
- **NO-05** Do not add product UI, Headless Host, readable secrets, arbitrary command/path parameters, registry publish or persistent worktree scratch/cache.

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
| `BEH-ITEM-01-004` Cancel / timeout | audit、pack、consumer smoke 被取消或超时 | staging 标 `failed`；无 publish authorization/registry mutation；可按 build id 清理 |
| `BEH-ITEM-01-019` Tauri thin package consumer / native Host+ACL boundary | Tauri-capable RC cut把implemented `@prologue/sdk/host/tauri`与accepted ITEM-02 native workspace/lock、三crate production tree、plugin build/permission files放入同一npm tarball；thin example从外部空root离线安装，显式只授权`prologue-host:default`，JS public declaration typecheck，Rust经installed-package固定path执行locked/offline metadata+check，并引用current accepted Host/Clock evidence | exact package/plan/API/native/ACL/Host-evidence identity时产生byte-stable receipt：JS只暴露`createTauriHost`且runtime=`not_applicable`，Rust只安装`prologue_host_tauri::init()`与one permission，security=`real_tauri_host`；root-only/空host entry、repository crate/workspace/git/替代path、漏/多/native或permission digest drift、wildcard/core/fs/shell/network permission、旧/Mock/shape/focused-test-only results、lock drift、build unavailable/fail/timeout/cancel或cleanup不明均stable fail且零passed/security claim；重试必须新scratch，失败不改tarball/Host source/SSOT |
| `BEH-ITEM-02-001` | **缺精确行为定义** | 设计未闭合 |
| `BEH-ITEM-02-002` | **缺精确行为定义** | 设计未闭合 |
| `BEH-ITEM-02-016` | **缺精确行为定义** | 设计未闭合 |

**允许修改**

- `examples/tauri-thin-shell/package.json` (create_or_modify)
- `examples/tauri-thin-shell/src-tauri/Cargo.lock` (create_or_modify)
- `examples/tauri-thin-shell/src-tauri/Cargo.toml` (create_or_modify)
- `examples/tauri-thin-shell/src-tauri/capabilities/default.json` (create_or_modify)
- `examples/tauri-thin-shell/src-tauri/src/lib.rs` (create_or_modify)
- `examples/tauri-thin-shell/src/main.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-01/tauri-thin-v1.bundle.json` (create_or_modify)
- `scripts/test-tauri-thin.mjs` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- No Headless Host or product UI; no Tauri-only JS execution in Node; no copied Host handler/codec/storage; no repository workspace/path/git substitute; no extra Tauri permission; no Mock/fixture/shape/compile claim as real Host evidence

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | The RC is root-only, host/tauri unavailable, or API report has zero/extra/wrong Host members. | Pure preflight returns TAURI_THIN_HOST_SURFACE_INVALID before scratch and emits no receipt. |
| `CASE-02` | NativeBundleManifest omits/adds/replaces a crate file or does not match accepted WO-ITEM-02-008 digests. | Pure preflight returns TAURI_THIN_NATIVE_BUNDLE_INVALID; neither install nor Cargo starts. |
| `CASE-03` | Cargo.toml uses repository/workspace/git/other path or package.json uses workspace/range/registry fallback. | Static preflight returns TAURI_THIN_DEPENDENCY_INVALID before build. |
| `CASE-04` | WO-ITEM-02-008/012 is old, tests_passed, Mock/shape-only, unresolved, or 012 binds another 008 identity. | Preflight returns TAURI_THIN_SECURITY_EVIDENCE_INVALID and cannot emit real_tauri_host. |
| `CASE-05` | JavaScript imports raw @tauri-apps invoke, deep source, arbitrary command/path or readable secret. | Static public-boundary check returns TAURI_THIN_HOST_SURFACE_INVALID before any privileged execution. |
| `CASE-06` | Cargo.lock contains git/absolute path/drift or cargo metadata/check fails under --locked --offline. | The task returns dependency/build failure with no passed or real-host receipt and deletes scratch. |
| `CASE-07` | macOS/Rust/Node/pnpm/Cargo is unavailable, or install/build times out or is cancelled. | A distinct unavailable/timeout/cancel code is recorded; success/security claims remain absent. |
| `CASE-08` | Validation succeeds but scratch cleanup cannot be proven. | TAURI_THIN_CLEANUP_FAILED replaces success; only an opaque quarantine ref may remain. |

### Definition of Done

- [ ] **DOD-01** The eight repository outputs exactly implement the frozen spec: JS only uses createTauriHost, Rust only installs prologue_host_tauri::init from the installed npm package, capability JSON grants only prologue-host:default, and Cargo.lock is generated/consumed offline and locked.
- [ ] **DOD-02** One canonical plan binds BuildManifest/API/EntrypointPlan/tarball, implemented one-symbol Host surface and NativeBundleManifest exact bytes to current accepted WO-ITEM-02-008/012 evidence.
- [ ] **DOD-03** VAL-004 proves real external offline install, declaration typecheck and locked Cargo checks; VAL-015 independently proves pure/static mutation coverage; failures, timeout, cancellation and uncertain cleanup emit no passed or security receipt.

### 必跑命令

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
