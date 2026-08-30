# WO-ITEM-01-009 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-009` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M1` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 wrapping-too-thin：current passing CLI leftover-pin vs 已红的 architecture/api-report/reproducible-build 测试 pin） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |

## 1. 功能与目标

维护者能在每次变更和发布前得到同一套 fail-closed required checks；未审 API breaking、污染包、非确定构建或未授权发布都无法绕过。

**本次交付：** 写 .github/workflows/ci.yml、.github/workflows/release.yml；owner ITEM-01；required checks 显式列出

## 2. 必要背景与系统边界

架构、API、package integrity 和 RC staging 的 current gates 已 accepted。本页只组合它们的 CI/release control plane，禁止工作流继续消费旧 revision 成功。不解锁 01-012 / 01-008。不制造 11-cut。

**系统位置：** GitHub workflows 只负责编排既有治理命令和 evidence，不拥有 API baseline、VENDOR、release state machine、package scanner 或 registry credentials。

**上游已冻结事实**

- WO-ITEM-01-001 toolchain/lock bootstrap 已 `done/accepted`。
- WO-ITEM-01-003 / 004 / 004-A architecture 与 API compatibility 已 `done/accepted`。
- WO-ITEM-01-005 package-integrity 已 `done/accepted`。
- WO-ITEM-01-006 / 006-A deterministic RC 已 `done/accepted`。current implemented 闭集 10 键，不是 11-cut；本页 CI 不要求 11-cut。
- Vitest JSON receipt parser 是本页 workflow 内 closed-read：`success===true`、`numFailedTests===0`、`numPassedTests>=1`、pending/todo/skipped 均为 0。process exit 0 不足。不得新写独立 parser 脚本。

**下游消费者**

- WO-ITEM-01-010 根据真实 required checks 编写 versioning 与 release 文档。
- WO-ITEM-01-014 读取 CI/trace/evidence fixed point 来执行 M8 Core capability gate。

**不做**

- 不在 workflow 内自动更新 API report、VENDOR、requirements、trace 或 baseline。
- 不直接发布 registry，也不把 credential 暴露给 pull_request 或任意脚本输出。
- 不把 executor 自写 workflow smoke 当作 GitHub permission/event matrix 的唯一证明。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | CI event policy<br>ITEM-01 workflow | event type, immutable source revision and permission envelope → allowed check graph | pull requests remain read-only and credential-free |
| 2 | governance check graph<br>existing ITEM-01 scripts | frozen source/toolchain/package/API inputs → test results | checks cannot update design truth or baselines |
| 3 | release authorization<br>release-staging state machine | all accepted receipts plus approval and lease → publish authorization or stable denial | registry mutation remains outside this Work Order |

## 4. 技术逻辑

### 模块职责

- **RESP-01** ci.yml maps untrusted and trusted events to an explicit immutable required-check graph with least permissions.
- **RESP-02** release.yml consumes accepted receipts, explicit approval and a version lease but does not own baseline or registry mutation logic.

### 必须实现的机制

- **MECH-01** ci.yml has exactly four required jobs `architecture`、`api-report`、`package-integrity`、`reproducible-build`; each runs on `macos-15`, installs with `corepack pnpm install --frozen-lockfile`, then runs the **current passing** gate of that job. Checkout is pinned to `de0fac2e4500dabe0009e67214ff5f5447ce83dd`, setup-node to `395ad3262231945c25e8478fd5baf05154b1d79f`, and Node to `24.14.0`。`architecture` leftover-pin `node scripts/check-architecture.mjs --verify-only` stdout `ARCHITECTURE_VALID`。`api-report` leftover-pin `node scripts/generate-api-report.mjs --verify-baseline` JSON `status=matched`。`package-integrity` leftover-pin focused Vitest JSON + closed parser（`success===true`、`numFailedTests===0`、`numPassedTests>=1`、pending/todo=0）。`reproducible-build` leftover-pin `node scripts/generate-entrypoints.mjs --verify-only` stdout `ENTRYPOINT_PLAN_VALID`（current 10-binding plan；不调用已对 current tree `BUILD_INPUT_INVALID` 的 `build-sdk-rc` CLI）。不得把 stale `architecture.test.ts` / `api-report.test.ts` / `reproducible-build.test.ts` pin 当本页 required job。
- **MECH-02** ci.yml accepts only pull_request(opened/synchronize/reopened) and push(main), with top-level `contents: read`; its concurrency key is `${{ github.workflow }}-${{ github.ref }}` and pull-request code has no secrets, id-token, packages or write permission.
- **MECH-03** release.yml accepts only `workflow_dispatch` with required immutable `buildId`, uses `contents: read`, `environment: prologue-release`, same-build concurrency without cancellation, and re-runs the four current passing CI gates in one job. It contains zero publish command.不调用 `build-sdk-rc` / `release-staging inspect`（current CLI 对 10-binding tree 为 `BUILD_INPUT_INVALID`）；不解锁 01-008。

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| checks_pending | all exact receipts pass and provenance matches | verified | no publish credential has been used<br>frozen inputs and artifact digests remain unchanged |
| verified | protected approval and version lease acquired | publish_authorized | authorization names the exact build manifest<br>only one lease holder exists |
| checks_pending | failure, cancellation, timeout, skipped gate or digest mismatch | failed | no publish authorization exists<br>failure receipt is retained and redacted |

### 禁止替代实现

- **NO-01** Do not regenerate API reports, VENDOR records, requirements, deleted legacy governance files or lockfiles inside validation workflows.
- **NO-02** Do not expose secrets or write permissions to pull_request code, logs, artifacts or fork-controlled commands.
- **NO-03** Do not publish on test success alone, bypass approval/lease, accept skipped scanners or use broad labels in place of exact checks.

## 5. Contract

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

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-001` Happy path | 从干净 revision 构建并 pack SDK | 相同 source/toolchain/lock/entrypoint-plan/API/integrity 产生同一 tarball、SBOM 与 BuildManifest schema 2 digest；clean consumer 对 21 target resolution/typecheck，并只执行 `implemented ∩ environment` |
| `BEH-ITEM-01-002` Validation / deny | 未声明 specifier、deep import、不支持 environment，或 `unavailable` 空模块能 import | resolver 返回对应稳定 code；内部文件不成为隐式 API；resolution/import success 不升级 capability truth，unavailable 仍不执行且不计 evidence |
| `BEH-ITEM-01-003` Validation / deny | 真实 npm gzip tarball 含 `@adeptify/*`、policy 外或非 exact dependency、path/git/url/workspace/link dep、未登记 vendor、synthetic secret、产品 UI，或 archive 使用越界 path/link/device/重复 entry/非法 PAX/超限解压 | integrity fail-closed；结构/reader/policy 不可信返回 `SCANNER_UNAVAILABLE`，内容 deny 返回稳定 finding；finding 只有 rule/relative ref/digest |
| `BEH-ITEM-01-004` Cancel / timeout | audit、pack、consumer smoke 被取消或超时 | staging 标 `failed`；无 publish authorization/registry mutation；可按 build id 清理 |
| `BEH-ITEM-01-005` Idempotency | 同一 BuildInput 重复构建 | byte-identical tarball 与 manifest；时间、临时目录和并发顺序不污染 |
| `BEH-ITEM-01-006` Crash / recovery | 在 building/verified/publish_authorized 任一 fence 崩溃 | registry 无半版本；重启校验完整 receipt 后续跑，否则 quarantine 并重建 |
| `BEH-ITEM-01-007` Concurrency | 两个 job 构建/发布同 package version | 构建可并行但 digest 必须相同；publish lease 只允许一个，另一个 `RELEASE_VERSION_CONFLICT` |
| `BEH-ITEM-01-008` Versioning | exact 21-entry source-binding/declaration report 上出现 member additive、unavailable→implemented、member/entrypoint target removal/change、implemented→unavailable、breaking-declared、breaking-undeclared | additive 为 `compatible` 或 patch 的 `review_required`；移除/退化/target 改变为 `breaking` 且仅 major allowed；未声明返回 `BREAKING_CHANGE_UNDECLARED`；空 declaration 不得冒充 implemented |
| `BEH-ITEM-01-009` Mock parity | testing 与生产 report 对比 | 缺 method/error/state branch 即失败；额外 Host security claim 同样失败 |
| `BEH-ITEM-01-010` Redaction | scanner/build error 含本机路径或 fake secret | evidence 只含 workspace-relative ref、rule ID、digest/causeRef；原文不可检索 |

**允许修改**

- `.github/workflows/ci.yml` (create_or_modify)
- `.github/workflows/release.yml` (create_or_modify)
- `packages/sdk/test/governance/ci-workflows.test.ts` (create)
- `packages/sdk/test/fixtures/item-01/ci-workflows-v1.json` (create)
- `docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}`
- `docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-009.md`
- `docs/items/ITEM-01-repository-governance/roadmap.md`
- `GOAL.md`

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- workflow 不得自行更新 API report/VENDOR；无 approval 不 publish

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | A fork pull request changes workflow files or commands. | It receives read-only checks with no secrets and cannot enter release authorization. |
| `CASE-02` | One required scanner is skipped, unavailable, timed out or reports success=false despite process exit zero. | The check graph and release remain failed with the exact missing assertion. |
| `CASE-03` | API baseline or generated report differs from source declarations. | The workflow fails and does not rewrite either artifact. |
| `CASE-04` | Two `workflow_dispatch` jobs share the same `buildId`. | They share concurrency group `${{ github.workflow }}-${{ inputs.buildId }}` with `cancel-in-progress: false`；zero publish；不调用 `build-sdk-rc`。 |

### Definition of Done

- [x] **DOD-01** ci.yml 四 required jobs 各跑 current passing gate（architecture CLI / api-report CLI / package-integrity Vitest JSON / entrypoints CLI）。
- [x] **DOD-02** Untrusted events cannot publish。trusted `workflow_dispatch` 只重跑四条 current passing gates，`environment: prologue-release`，无 registry mutation。

### 必跑命令

- **VAL-ITEM-01-001** `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/ci-workflows.test.ts packages/sdk/test/governance/package-integrity.test.ts --maxWorkers=1 --fileParallelism=false` (cwd `.`, timeout 240s, exit 0)
- `node scripts/check-architecture.mjs --verify-only`
- `node scripts/generate-api-report.mjs --verify-baseline`
- `node scripts/generate-entrypoints.mjs --verify-only`
- `node scripts/check-docs.mjs`

## 8. 失败与恢复

- 开始前：确认前置任务、输入文件和允许修改范围；不满足时停止，不产生产品改动。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 先确认本页顶部 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认前置 Work Order 和本任务声明的输入已完成（01-003～006 accepted；不要求 11-cut）。
3. 只修改“允许修改”清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
5. 独立 A 级 review Blocker/P1=0 后 `ready/done/accepted`。不解锁 01-012 / 01-008 / 01-014 leftover。
