# ITEM-01 Repository Governance Plan

规格版本：`1.0.0-rc.1`。状态与关闭证据只写入 `docs/development/ssot.md`；本文冻结实现边界，不是 Work Order。

## 目标与边界

交付一个在无 Adeptify checkout 环境中可安装、构建、测试和生成 private/proprietary RC 的 `@prologue/sdk` 单包多入口基线，并把 package boundary、来源许可、API compatibility、可重复构建和发布清洁度变成 fail-closed 门禁。ITEM-01 只拥有治理、package manifest、生成式 entrypoint glue 与验证 harness；Runtime/Host/领域 public surface 分别由其领域 Item 拥有。

覆盖 `G1～G8`、`N1～N6/N8～N10`、`R-06/R-07`、`O-03/O-04`、`KIT-01～KIT-06`、`DX-01～DX-03`、`AC-1/2/5/6/12/13/15/16/19/20/24`。本 Item 是 Quick AI App composition、starter matrix 与 five-domains integration root 的单一 owner；领域实现仍归对应 Item。当前按 SSOT 的 D-01、D-03、D-06 推荐值完成设计，仍等待一骏确认：不承诺 442-symbol drop-in、包名为 `@prologue/sdk`、Headless Host 为 P1；D-04 已确认 Adeptify vendor-in 作者授权，但仍要求逐文件登记。

## 冻结 toolchain

| 工具 | 支持值 | 拒绝规则 |
|---|---|---|
| Node.js | `24.14.0` | major/minor/patch 任一不同均由 bootstrap 拒绝；升级必须改本规格与 build identity |
| pnpm | `11.9.0` | `packageManager` 与 Corepack resolved version 必须相同 |
| TypeScript | `5.9.3` | `strict: true`；不得用另一编译器生成 API report |
| Rust | `1.96.0`，profile `minimal`，component `rustfmt,clippy` | `rust-toolchain.toml` 与 manifest 不同即拒绝 |
| Tauri JS API | `2.11.1` | lockfile 必须精确，不接受浮动 range 作为 build identity |
| Tauri CLI | `2.11.4` | thin consumer build 必须使用此版本 |
| Tauri Rust crate | `2.11.5` | `Cargo.lock` 精确锁定；升级需 Host contract review |

版本是 RC 可重复构建输入，不是未来永久支持承诺。

## Prerequisite 与消费者

- 本 Item 无上游实现 prerequisite。每个 Action 必须以本 Item 对应 CTR 与 BEH 为输入，不得以未冻结 Runtime 类型补洞。
- ITEM-02 消费 CTR-ITEM-01-001、CTR-ITEM-01-004、CTR-ITEM-01-005；ITEM-03～25 消费 CTR-ITEM-01-001、CTR-ITEM-01-002、CTR-ITEM-01-003、CTR-ITEM-01-005。
- ITEM-27 AppData 将消费 package/testing/integrity 门，但 App collection 与产品实体不进入本 Item。
- ITEM-30 消费 API diff、integrity、tarball、consumer evidence 与 compat 删除门；四消费者只作为 clean tarball fixtures，不把 Journey、Exhibition、Collision preference 或 Flyleaf Project/Document 类型放进 SDK。

Pin rule：本 Item 的 CTR/BEH 只从 `docs/items/ITEM-01-repository-governance/contract.md` 与 `behavior.md` 解析。每个 Action 写文件前，dispatcher 必须在 action evidence 记录 source path、声明版本与文件 SHA-256；ID 缺失、版本不是 `1.0.0-rc.1` 或 digest 相比审核输入改变时，以 `precondition_failed` 零写入停止，不能换用相近 ID 或执行者自拟语义。

## 原子 Actions

所有路径均相对 `/Users/yijunwang/code/prologue`。表中 owner 是未来文件的唯一写入 owner；其他 Item 只能提交独立 domain surface，由 ITEM-01 generator 发现，不能编辑 ITEM-01 文件。

| Action | 精确 prerequisite | Input | 单一 outcome / output（owner） | Deny scope |
|---|---|---|---|---|
| ACT-ITEM-01-001 | CTR-ITEM-01-004；BEH-ITEM-01-001、BEH-ITEM-01-005 | 上表 toolchain tuple | 写 `package.json`、`pnpm-workspace.yaml`、`tsconfig.base.json`、`rust-toolchain.toml`、`.npmrc`；owner ITEM-01；toolchain probe 生成同一 `BuildInput` | 不创建 Runtime 类型；不改 requirements/architecture/ssot |
| ACT-ITEM-01-002 | ACT-ITEM-01-001；CTR-ITEM-01-001；BEH-ITEM-01-001、BEH-ITEM-01-002、BEH-ITEM-01-011 | `FX-ITEM-01-001` export manifest | 写 `packages/sdk/package.json`、`packages/sdk/src/package-info.ts`、`scripts/generate-entrypoints.mjs`；owner ITEM-01；生成未提交的 `.generated/entrypoints/*` | 不写任何领域实现；不手写 deep export；不创建 `@prologue/adeptify-compat` |
| ACT-ITEM-01-003 | ACT-ITEM-01-002；CTR-ITEM-01-001、CTR-ITEM-01-003；BEH-ITEM-01-002、BEH-ITEM-01-003 | dependency-layer manifest 与 `FX-ITEM-01-002` | 写 `scripts/check-architecture.mjs`、`packages/sdk/test/governance/architecture.test.ts`；owner ITEM-01 | 不自动修复 import；禁止读写 consumer 产品源码 |
| ACT-ITEM-01-004 | ACT-ITEM-01-002；CTR-ITEM-01-002；BEH-ITEM-01-008 | emitted declarations、`FX-ITEM-01-003、FX-ITEM-01-004` | 写 `scripts/generate-api-report.mjs`、`scripts/check-api-compat.mjs`、`packages/sdk/test/governance/api-report.test.ts`、`api-report/@prologue-sdk.api.md`；owner ITEM-01 | 不把 generated report 当设计真相源；不接受未声明 breaking |
| ACT-ITEM-01-005 | ACT-ITEM-01-002；CTR-ITEM-01-003；BEH-ITEM-01-003、BEH-ITEM-01-010 | tarball、`docs/VENDOR.md`、dependency policy、`FX-ITEM-01-005` | 写 `scripts/check-package-integrity.mjs`、`packages/sdk/test/governance/package-integrity.test.ts`；owner ITEM-01 | scanner unavailable 不得 pass；不得输出 secret/body/绝对路径 |
| ACT-ITEM-01-006 | ACT-ITEM-01-001、ACT-ITEM-01-004、ACT-ITEM-01-005；CTR-ITEM-01-004；BEH-ITEM-01-004、BEH-ITEM-01-005、BEH-ITEM-01-006、BEH-ITEM-01-007 | clean source revision + lockfiles | 写 `scripts/build-sdk-rc.mjs`、`scripts/release-staging.mjs`、`packages/sdk/test/governance/reproducible-build.test.ts`；owner ITEM-01；只生成 `dist/rc/*`、SBOM 与 manifest | 不 publish 到 registry；不复用脏 staging；不覆盖同版本 lease |
| ACT-ITEM-01-007 | ACT-ITEM-01-006；CTR-ITEM-01-001、CTR-ITEM-01-003、CTR-ITEM-01-005；BEH-ITEM-01-001、BEH-ITEM-01-002、BEH-ITEM-01-009、BEH-ITEM-01-012 | RC tarball、`FX-ITEM-01-006` | 写 `examples/clean-consumer/package.json`、`examples/clean-consumer/tsconfig.json`、`examples/clean-consumer/src/index.ts`、`scripts/test-clean-consumer.mjs`；owner ITEM-01 | consumer 不得 workspace-link、path/git depend、deep import 或引用仓内 source |
| ACT-ITEM-01-008 | ACT-ITEM-01-006；CTR-ITEM-01-001、CTR-ITEM-01-003；BEH-ITEM-01-001、BEH-ITEM-01-004 | RC tarball、D-02/D-06、`FX-ITEM-01-007` | 写 `examples/tauri-thin-shell/package.json`、`examples/tauri-thin-shell/src/main.ts`、`examples/tauri-thin-shell/src-tauri/Cargo.toml`、`examples/tauri-thin-shell/src-tauri/src/lib.rs`、`scripts/test-tauri-thin.mjs`；owner ITEM-01 | 不实现 Headless Host；不模拟安全证明；不放产品 UI |
| ACT-ITEM-01-009 | ACT-ITEM-01-003、ACT-ITEM-01-004、ACT-ITEM-01-005、ACT-ITEM-01-006；CTR-ITEM-01-002、CTR-ITEM-01-003、CTR-ITEM-01-004；BEH-ITEM-01-001、BEH-ITEM-01-002、BEH-ITEM-01-003、BEH-ITEM-01-004、BEH-ITEM-01-005、BEH-ITEM-01-006、BEH-ITEM-01-007、BEH-ITEM-01-008、BEH-ITEM-01-009、BEH-ITEM-01-010 | validation receipts | 写 `.github/workflows/ci.yml`、`.github/workflows/release.yml`；owner ITEM-01；required checks 显式列出 | workflow 不得自行更新 API report/VENDOR；无 approval 不 publish |
| ACT-ITEM-01-010 | ACT-ITEM-01-007、ACT-ITEM-01-008、ACT-ITEM-01-009；CTR-ITEM-01-001、CTR-ITEM-01-002、CTR-ITEM-01-003、CTR-ITEM-01-004、CTR-ITEM-01-005 | public surfaces 与 evidence | 写 `docs/getting-started.md`、`docs/versioning.md`；owner ITEM-01 | 不改 `docs/VENDOR.md`；不承诺未实现 capability；不复制 Adeptify 文档正文 |
| ACT-ITEM-01-011 | M2 P0；ACT-ITEM-01-002；CTR-ITEM-01-006；CTR-ITEM-02-001、CTR-ITEM-02-002；BEH-ITEM-01-013 | `FX-ITEM-01-009` preset/Host matrix | 写 `packages/sdk/src/composition/capability-presets.ts`、`packages/sdk/src/composition/capability-truth.ts`、`packages/sdk/test/governance/capability-presets.test.ts`；owner ITEM-01；ITEM-02 只消费 plan/truth Port | 不创建第二 Runtime/Policy owner；preset 不 silent fallback；缺 required 不 ready |
| ACT-ITEM-01-012 | M2 P0；ACT-ITEM-01-006、ACT-ITEM-01-011；CTR-ITEM-01-001、CTR-ITEM-01-003、CTR-ITEM-01-005、CTR-ITEM-01-006、CTR-ITEM-01-007；BEH-ITEM-01-001、BEH-ITEM-01-002、BEH-ITEM-01-003、BEH-ITEM-01-009、BEH-ITEM-01-012、BEH-ITEM-01-013、BEH-ITEM-01-014 | clean RC + six starter manifests + TestKit/Tauri matrix | 写 `templates/ai-app/**`、`templates/app-adapter/**`、`scripts/test-starter-matrix.mjs`、`scripts/test-host-swap.mjs`、`packages/sdk/test/governance/starter-matrix.test.ts`；owner ITEM-01；关闭 KIT/DX/AC-24 primary integration | template不含产品DTO；App domain/UI不import raw event/transport/repository；Host swap不改App-owned files；不把Mock安全当Tauri证据 |
| ACT-ITEM-01-013 | M7 P0；ACT-ITEM-01-012；CTR-ITEM-01-008；ITEM-18～23 accepted public/test contracts；BEH-ITEM-01-015 | exact five-domain refs + domain-owned example fragments | 写 `examples/five-domains/package.json`、`examples/five-domains/tsconfig.json`、`examples/five-domains/src/main.ts`、`examples/five-domains/test/e2e.test.ts`、`scripts/test-five-domains.mjs`；owner ITEM-01 integration root；关闭 AC-5/AC-13 E2E | 不写各领域 fragment/repository/handler；不复刻 Admin；MCP/Tool无旁路；无Nexus UI/产品DTO |
| ACT-ITEM-01-014 | M8 release governance；ACT-ITEM-01-005、ACT-ITEM-01-009、ACT-ITEM-01-012、ACT-ITEM-01-013；CTR-ITEM-01-009；BEH-ITEM-01-016 | `requirements.md` §6.3/§6.5/§6.10 exact section snapshots、`FX-ITEM-01-012` reviewed mapping、machine trace manifest、accepted evidence-set digest | 写 `scripts/verify-capability-coverage.mjs`、`packages/sdk/test/governance/capability-coverage.test.ts`；owner ITEM-01；生成 build-time `CapabilityCoverageReport` 并关闭 G4/G5/AC-12/AC-15/AC-16 release conformance | 不导出 runtime/testing API；不修改 requirements/trace/evidence/SSOT；不自动猜测 scope；不允许 broad test/example 标签或非 accepted evidence 通过 |

## Entrypoint 与文件 owner

- ITEM-01 永久拥有 package manifest、entrypoint generator、generated entrypoint layout 与 root `package-info`。生成产物不提交。
- 领域 Item 只拥有 `packages/sdk/src/<domain>/public.ts`；generator 使用固定映射生成 root/subpath barrel。一个领域没有 public surface 时生成 `export {}`，不创造占位 Runtime/Host 类型。
- subpath 映射固定为：`model→ITEM-03`、`session→ITEM-04`、`function→ITEM-05`、`app-data→ITEM-27`、`agent→ITEM-07/08`、`character→18`、`memory→19`、`skill→20`、`tool→14`、`artifact→23`、`mcp→21`、`source→ITEM-23`、`delivery→ITEM-29`、`data-source→ITEM-28`、`host/tauri→02/13`、`testing→各 Item 的 test exports，由 ITEM-01 generator 汇总`。
- `@prologue/adeptify-compat` 仅由 ITEM-30 拥有，永不写入 `packages/sdk/package.json#exports`。

## Stable fixtures

| Fixture ID | Path | Source / sensitivity / license | Oracle |
|---|---|---|---|
| FX-ITEM-01-001 | `packages/sdk/test/fixtures/item-01/export-manifest.v1.json` | hand-authored；public metadata；project-owned | 恰好 17 个正式 specifier，含 `model/session/function/app-data/source/delivery/data-source`；每个只解析一个 ESM/types target；任意 deep path 拒绝 |
| FX-ITEM-01-002 | `packages/sdk/test/fixtures/item-01/illegal-imports.v1.json` | hand-authored；无敏感；project-owned | domain→adapter、consumer deep import、`@adeptify/*` 三类均为 deny rule |
| FX-ITEM-01-003 | `packages/sdk/test/fixtures/item-01/api-additive-v1/` | generated declarations；无敏感；project-owned | verdict `compatible` |
| FX-ITEM-01-004 | `packages/sdk/test/fixtures/item-01/api-breaking-v1/` | generated declarations；无敏感；project-owned | 未声明 major 时 `BREAKING_CHANGE_UNDECLARED` |
| FX-ITEM-01-005 | `packages/sdk/test/fixtures/item-01/contaminated-package-v1/` | hand-authored fake token/product word/path dep；synthetic secret；project-owned | 四条 rule ID 全命中，report 不含 fake secret 原文或绝对路径 |
| FX-ITEM-01-006 | `packages/sdk/test/fixtures/item-01/clean-consumer-v1/` | hand-authored；无敏感；project-owned | 从复制到空目录的 tarball 安装/typecheck/run，网络关闭也通过 |
| FX-ITEM-01-007 | `packages/sdk/test/fixtures/item-01/tauri-thin-v1/` | hand-authored；无 secret；project-owned | macOS Tauri build 使用 tarball；未安装/缺 Host capability 明确失败 |
| FX-ITEM-01-008 | `packages/sdk/test/fixtures/item-01/release-crash-v1.json` | generated fault schedule；无敏感；project-owned | staging 后每个 crash point 都不产生半发布版本；重跑 digest 相同 |
| FX-ITEM-01-009 | `packages/sdk/test/fixtures/item-01/capability-preset-matrix-v1.json` | hand-authored module/Host truth；无敏感；project-owned | three presets、override conflict、required unavailable、optional unavailable、truth digest exact |
| FX-ITEM-01-010 | `packages/sdk/test/fixtures/item-01/starter-matrix-v1.json` | hand-authored six starter manifests；无产品正文；project-owned | 每个只用公开tarball；model/finite Host swap App-owned digests不变；adapter raw boundary deny |
| FX-ITEM-01-011 | `packages/sdk/test/fixtures/item-01/five-domains-e2e-v1.json` | synthetic exact refs/crash/reattach schedule；无用户正文；project-owned | Character→Memory→Skill→Tool/MCP→Artifact及restart的单一 integration oracle |
| FX-ITEM-01-012 | `packages/sdk/test/fixtures/item-01/capability-coverage-v1.json` | hand-authored reviewed §6.3/§6.5/§6.10 row-key→exact requirement/link/gate mapping + synthetic trace/evidence-set cases；无 evidence 正文；project-owned | 完整 exact-set + digest 一致 + 全 required evidence accepted 才 pass；缺 row/link/gate/evidence、额外/重复 row、scope drift、digest mismatch、submitted/superseded/rejected evidence 及仅 broad test/example 标签逐一 fail stable code |

Fixture 更新必须递增文件名版本，并由 API reviewer 记录 oracle 变化；禁止原地改变 v1 意义。

## Exact validation

每条命令 `cwd=/Users/yijunwang/code/prologue`、expected exit `0`，环境只允许 `CI=1` 与 fixture 声明值。command receipt 由 CI 保存到列出的 evidence path。

| Validation ID | argv | Timeout | Expected exit | Proves | Evidence |
|---|---|---:|---:|---|---|
| VAL-ITEM-01-001 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/governance/architecture.test.ts","packages/sdk/test/governance/api-report.test.ts","packages/sdk/test/governance/package-integrity.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-01/VAL-ITEM-01-001.json"]` | 120s | 0 | CTR-ITEM-01-001、CTR-ITEM-01-002、CTR-ITEM-01-003；BEH-ITEM-01-002、BEH-ITEM-01-003、BEH-ITEM-01-008、BEH-ITEM-01-010、BEH-ITEM-01-011 | `artifacts/evidence/item-01/VAL-ITEM-01-001.json` |
| VAL-ITEM-01-002 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/governance/reproducible-build.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-01/VAL-ITEM-01-002.json"]` | 180s | 0 | CTR-ITEM-01-004；BEH-ITEM-01-004、BEH-ITEM-01-005、BEH-ITEM-01-006、BEH-ITEM-01-007 | `artifacts/evidence/item-01/VAL-ITEM-01-002.json` |
| VAL-ITEM-01-003 | `["node","scripts/test-clean-consumer.mjs","--fixture","FX-ITEM-01-006","--evidence","artifacts/evidence/item-01/VAL-ITEM-01-003.json"]` | 180s | 0 | CTR-ITEM-01-001、CTR-ITEM-01-003、CTR-ITEM-01-005；BEH-ITEM-01-001、BEH-ITEM-01-002、BEH-ITEM-01-009、BEH-ITEM-01-012 | `artifacts/evidence/item-01/VAL-ITEM-01-003.json` |
| VAL-ITEM-01-004 | `["node","scripts/test-tauri-thin.mjs","--fixture","FX-ITEM-01-007","--evidence","artifacts/evidence/item-01/VAL-ITEM-01-004.json"]` | 600s | 0 | CTR-ITEM-01-001、CTR-ITEM-01-003、CTR-ITEM-01-004；BEH-ITEM-01-001、BEH-ITEM-01-004、BEH-ITEM-01-006 | `artifacts/evidence/item-01/VAL-ITEM-01-004.json` |
| VAL-ITEM-01-005 | `["node","scripts/build-sdk-rc.mjs","--verify-only","--evidence","artifacts/evidence/item-01/VAL-ITEM-01-005.json"]` | 300s | 0 | CTR-ITEM-01-001、CTR-ITEM-01-002、CTR-ITEM-01-003、CTR-ITEM-01-004；BEH-ITEM-01-001、BEH-ITEM-01-005 | `artifacts/evidence/item-01/VAL-ITEM-01-005.json` |
| VAL-ITEM-01-006 | `["node","scripts/test-starter-matrix.mjs","--fixture","FX-ITEM-01-010","--evidence","artifacts/evidence/item-01/VAL-ITEM-01-006.json"]` | 900s | 0 | CTR-ITEM-01-006/007；BEH-ITEM-01-013/014；KIT-01～06、DX-01～03、AC-24 | `artifacts/evidence/item-01/VAL-ITEM-01-006.json` |
| VAL-ITEM-01-007 | `["node","scripts/test-five-domains.mjs","--fixture","FX-ITEM-01-011","--evidence","artifacts/evidence/item-01/VAL-ITEM-01-007.json"]` | 900s | 0 | CTR-ITEM-01-008；BEH-ITEM-01-015；AC-5/AC-13 | `artifacts/evidence/item-01/VAL-ITEM-01-007.json` |
| VAL-ITEM-01-008 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/governance/capability-coverage.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-01/VAL-ITEM-01-008.json"]` | 180s | 0 | CTR-ITEM-01-009；BEH-ITEM-01-016；G4/G5、AC-12/AC-15/AC-16 | `artifacts/evidence/item-01/VAL-ITEM-01-008.json` |

污染 fixture 的 deny 是测试内部 assertion；不得把“命令返回非零”当作 CI success oracle。

## Action failure、rollback 与 handoff

- **提交前失败**：删除该 Action 自己的 untracked staging/evidence；不得修改 API baseline、VENDOR 或 lockfile 来让测试通过。
- **部分提交**：只回退当前 Action 的精确 output；若已被后续 Action 消费，停止并输出 dependency receipt，禁止跨 Action 自动回滚。
- **进程崩溃**：`dist/rc/staging/<build-id>` 必须带 incomplete marker；恢复先校验 source/toolchain/input digests，再续跑或隔离，绝不直接 publish。
- **不可回滚**：registry publish 不属于本 Item Actions；release workflow 的 publish step 必须人工授权且使用 immutable version。若外部 publish 已发生，只能发补偿版本，不能覆盖。
- **Contract review**：出现未列 specifier、toolchain 变化、gate verdict 新类别、scanner 需接触正文、或其他 Item 要编辑 ITEM-01 owner 文件时，立即停止，将证据写入 `artifacts/evidence/item-01/contract-review.json`，请求 SSOT 进入 `contract_review`。
- **handoff**：Luna executor 提交 scoped diff、八条 validation receipts、fixture digests、API report、tarball manifest、SBOM、污点扫描、`CapabilityCoverageReport` receipt 与 unresolved=`[]`；Sol reviewer 核对 CTR/BEH、entrypoint owner、redaction、可重复性、逐 exact row accepted evidence 和四消费者/ITEM-27/30 可消费性。Reviewer 接受前不得宣称 Item 完成。

## 退出门

全部 CTR/BEH 有上表 deterministic evidence；clean consumer 与真实 Tauri thin consumer 只安装 tarball；starter matrix/Host swap 关闭 KIT/DX/AC-24，five-domains root 关闭 AC-5/AC-13 且不获得领域 owner；无 `@adeptify/*`、path/git dependency、deep import、未登记 vendor、secret 或产品 UI；API report、provenance、package content、Mock parity 和 dependency audit 是 required checks。M8/1.0 还必须产生 `CapabilityCoverageReport.verdict=pass`：§6.3/§6.5/§6.10 的 reviewed exact row set 与 `FX-ITEM-01-012` 完全相等，每行有 exact requirement/link/gate，accepted evidence-set digest 与 machine trace manifest 一致且所有 required evidence 均为 `accepted`；任何遗漏、额外/重复项、scope drift、非 accepted evidence 或仅 broad test/example 标签都 fail-closed。
