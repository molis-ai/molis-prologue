# WO-ITEM-01-006 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-006` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M8` |

## 1. 功能与目标

Maintainers receive a byte-reproducible, content-addressed RC tarball whose BuildManifest schema 2 proves that source, toolchain, exact entrypoint plan, declaration graph, API report, integrity result, tarball and SBOM all belong to the same candidate, with crash-safe single-holder release staging.

**本次交付：** 仓库内只写 RC build/release scripts、fixtures 与 reproducibility test；在 validation harness 签发的仓库外空临时根生成 entrypoint plan、真实 TypeScript JS/declaration graph、API Report、RC tarball、SBOM 与 build manifest，并由 evidence 绑定同一 candidate 的精确 digest

## 2. 必要背景与系统边界

Bootstrap, API surface and package-integrity identities are the minimum independent prerequisites for packaging. This Action closes the artifact identity and release-staging layer before clean consumers, Tauri thin shell and CI can use a real RC.

**系统位置：** This Action is the build/release boundary after governance inputs and before consumer validation. build-sdk-rc compiles and packs in external scratch; release-staging verifies artifacts and owns lease/CAS fences; downstream tasks consume only digests and accepted receipts.

**上游已冻结事实**

- WO-ITEM-01-001, WO-ITEM-01-004 and WO-ITEM-01-005 are exact direct predecessors and are all pending; historical manifests cannot satisfy this revision.
- CTR-ITEM-01-004 freezes BuildManifest schema 2 and the building→verified→publish_authorized/published or failed/quarantined state model.
- The current entrypoint plan has root implemented and exactly 20 unavailable subpaths; unavailable may package explicit zero-member modules but must remain unavailable in plan/report/evidence.

**下游消费者**

- WO-ITEM-01-007 owns actual offline clean-consumer install/typecheck/execute and consumes this accepted base tarball plus the schema-2 source-plan-bound recipe produced here.
- WO-ITEM-01-008 cannot consume this root-only base cut as Tauri evidence; after WO-ITEM-02-008 is accepted, the Work Order must be updated ACT-ITEM-01-002/004/005/006 as a Tauri-capable cut containing NativeBundleManifest/1 and the exact three-crate tree.
- WO-ITEM-01-009 consumes build/reproducibility/staging receipts in CI/release workflows.
- WO-ITEM-01-012 consumes only a later accepted activation cut whose exact required entrypoints are implemented.

**不做**

- This Action does not publish to a registry, contact the network, authorize itself, execute clean consumers, or prove Tauri runtime behavior.
- It does not implement any unavailable domain entrypoint or synthesize export-empty replacements for a row marked implemented.
- It does not write dynamic tarball, SBOM, manifest, staging, lease or test outputs into the repository worktree.
- This task is the root-only base cut: host/tauri is unavailable, so package/native/** and NativeBundleManifest must be absent. A future Tauri-capable cut requires a new Work Order revision with accepted WO-ITEM-02-008 as a direct input; this task must not anticipate it by copying repository crates.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | accepted build inputs<br>WO-ITEM-01-001/004/005 | current accepted BuildInput, API surface and integrity receipts → one exact candidate identity set | read-only exact predecessor evidence; historical paths forbidden |
| 2 | entrypoint emission and TypeScript compilation<br>scripts/build-sdk-rc.mjs | accepted source-binding plan plus current source files and pinned compiler → same-candidate JS and declaration graph in external scratch | dispatcher-owned external empty scratch only |
| 3 | deterministic pack, SBOM and BuildManifest schema 2<br>scripts/build-sdk-rc.mjs | compiled outputs and all predecessor identities → npm gzip tarball, canonical SBOM, canonical BuildManifest and VERIFIED receipt | content-addressed external staging; repository unchanged |
| 4 | staging inspection and release lease<br>scripts/release-staging.mjs | staged artifact identities and holder/build/version refs → verified/non-publishable inspection and atomic lease/CAS fence | external durable lease namespace; no registry API |
| 5 | independent RC staging oracle<br>contract test suite | two builds, tarball bytes, staging mutations, concurrent holders and crash schedule → nine assertion results and mutation detections | external scratch cleaned; executor cannot edit oracle |

## 4. 技术逻辑

### 模块职责

- **RESP-01** build-sdk-rc owns external-scratch validation, current predecessor receipt loading, exact entrypoint compilation, deterministic pack, SBOM and BuildManifest schema 2 creation.
- **RESP-02** release-staging owns artifact reinspection, atomic single-holder lease, compare-and-swap fences and non-publishable crash/tamper states without registry access.
- **RESP-03** The clean-consumer fixture is only a schema-2 source-plan-bound downstream recipe: it binds candidate identities, all 21 resolution/typecheck targets and exact implemented-and-node execution expectations; install, typecheck and execution belong exclusively to WO-ITEM-01-007.

### 必须实现的机制

- **MECH-01** Load only current exact predecessor revisions/digests and reject historical test inputs, source drift, toolchain drift or an input changed by validation itself before VERIFIED.
- **MECH-02** Validate a dispatcher-issued external empty realpath root, reject symlink/containment/ownership ambiguity, and confine every dynamic artifact and lease write beneath it.
- **MECH-03** Consume the accepted source-binding plan and pinned TypeScript compiler; package emitted JS/declarations exactly, permitting zero-member output only for rows explicitly unavailable. In this root-only cut host/tauri is unavailable and native/** must be absent; a later implemented Host cut must be separately reissued with accepted ITEM-02 native inputs.
- **MECH-04** BuildManifest schema 2, SBOM and VERIFIED receipt must cross-bind source, toolchain, entrypoint plan, declaration graph, API, integrity, tarball and SBOM digests for one candidate.
- **MECH-05** Use deterministic code-unit sorting, fixed archive metadata and canonical JSON so two isolated builds produce identical tarball, SBOM and manifest digests.
- **MECH-06** Acquire a package-version lease atomically, update it with CAS and monotonic fence, rehash staged bytes before authorization, and keep crash/tamper/corrupt states non-publishable.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| empty external scratch | all current inputs validate and build begins | building | INCOMPLETE marker<br>no publish authorization<br>all writes contained |
| building | tarball, integrity, SBOM and manifest identities cross-validate | verified | INCOMPLETE removed<br>VERIFIED canonical<br>publishable=false<br>eligibleForAuthorization=true |
| verified | one holder acquires exact version/build/digest lease | held | exactly one winner<br>fence=1<br>other holders conflict |
| held | CAS plus full staging reinspection succeeds | publish_authorized | fence increments<br>old digest stale<br>no registry call |
| building or verified | crash, corruption or digest mismatch | failed or quarantined | publishable=false<br>no automatic replay<br>rebuild uses new build identity |

### 禁止替代实现

- **NO-01** Do not hardcode historical r16/r20 evidence, accept a predecessor by path existence, or let a current build consume superseded manifests.
- **NO-02** Do not synthesize all package entrypoints, use a custom text archive, trust a VERIFIED marker without recomputing bytes, or omit any schema 2 identity field.
- **NO-03** Do not execute clean consumers or Tauri, contact a registry, auto-publish, delete a durable lease, overwrite a same-version terminal state, or copy/glob ITEM-02 crates into this root-only cut.

## 5. Contract

### CTR-ITEM-01-004

- **Surface：** Build identity / RC staging
- **输入 / 输出：** `createBuildManifest(BuildInput,candidateIdentity)` 绑定 source/toolchain/entrypoint plan/declaration graph/API/integrity/tarball/SBOM digest；同 package version 由 lease fencing
- **稳定错误：** `BUILD_INPUT_INVALID`、`PROVENANCE_INCOMPLETE`、`BUILD_NON_DETERMINISTIC`、`RELEASE_VERSION_CONFLICT`、`STAGING_INCOMPLETE`
- **Mock / 消费方：** deterministic clock/source；release、support
- **版本：** manifest schema `2`；内容寻址

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-004` Cancel / timeout | audit、pack、consumer smoke 被取消或超时 | staging 标 `failed`；无 publish authorization/registry mutation；可按 build id 清理 |
| `BEH-ITEM-01-005` Idempotency | 同一 BuildInput 重复构建 | byte-identical tarball 与 manifest；时间、临时目录和并发顺序不污染 |
| `BEH-ITEM-01-006` Crash / recovery | 在 building/verified/publish_authorized 任一 fence 崩溃 | registry 无半版本；重启校验完整 receipt 后续跑，否则 quarantine 并重建 |
| `BEH-ITEM-01-007` Concurrency | 两个 job 构建/发布同 package version | 构建可并行但 digest 必须相同；publish lease 只允许一个，另一个 `RELEASE_VERSION_CONFLICT` |

**允许修改**

- `packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json` (create_or_modify)
- `packages/sdk/test/fixtures/item-01/release-crash-v1.json` (create_or_modify)
- `packages/sdk/test/governance/reproducible-build.test.ts` (create_or_modify)
- `scripts/build-sdk-rc.mjs` (create_or_modify)
- `scripts/release-staging.mjs` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 不 publish 到 registry；不复用脏 staging；不覆盖同版本 lease；不执行 clean-consumer 或 Tauri runtime

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Same accepted inputs build in two isolated scratch roots | Tarball, SBOM and BuildManifest digests are identical |
| `CASE-02` | Current plan has root implemented and 20 unavailable rows | All 21 targets exist, root is non-empty, only unavailable declarations are zero-member and plan/report identities agree |
| `CASE-03` | Builder references a historical test input or a current source input drifts | BUILD_INPUT_INVALID before verified staging |
| `CASE-04` | One BuildManifest schema 2 identity is missing or copied from another candidate | PROVENANCE_INCOMPLETE or BUILD_MANIFEST_INVALID |
| `CASE-05` | Two holders race for the same package version | Exactly one lease succeeds and the loser gets RELEASE_VERSION_CONFLICT |
| `CASE-06` | The winner advances with an exact lease digest then retries the stale digest | First CAS increments fence; stale retry conflicts |
| `CASE-07` | Tarball bytes are changed after VERIFIED | Inspection returns quarantined/failed and never eligible or publishable |
| `CASE-08` | Process crashes before pack, SBOM, manifest or completion | Every staging root remains failed/incomplete and non-publishable |
| `CASE-09` | Caller supplies repository-local, non-empty, symlinked or escaping scratch | STAGING_INCOMPLETE with zero dynamic repository output |

### Definition of Done

- [ ] **DOD-01** Two isolated builds produce identical real npm tarball, SBOM and BuildManifest schema 2 identities from current accepted inputs.
- [ ] **DOD-02** Crash, tamper, concurrent acquisition and stale CAS cases remain non-publishable with exact stable errors and one lease winner.

### 必跑命令

- **VAL-ITEM-01-002** `corepack pnpm exec vitest run packages/sdk/test/governance/reproducible-build.test.ts` (cwd `.`, timeout 180s, exit 0)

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
