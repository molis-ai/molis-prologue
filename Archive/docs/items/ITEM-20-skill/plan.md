# ITEM-20 Skill 实施计划

## 目标与边界

本 Item 交付 Skill manifest、精确版本 registry、文件系统发现、SkillIntent 双阶段接受、权限岛、`invoke-skill` system Tool target，以及 `finite/INLINE/FORK` 三种明确不同的执行形态，覆盖 SK-01～SK-14、ADM-02、AC-17。Skill 是声明式能力；发现与安装阶段不执行其正文、脚本或 hook。

纳入范围：

- register / update / unregister / get / list 与 Character exact binding。
- manifest schema、content hash、输入输出 schema、超时、幂等、权限声明和 userInvocable/autoInvocable。
- 目录发现及 .gitignore/.ignore 合并；P1 git pack 通过 Host 网络与内容寻址缓存。
- prepareSkillIntent → inspect → accept 时复验 hash。
- `listIndex → view → readResource` 渐进式披露；Run 冻结索引，正文只经 Host 直写 `ResultResource`。
- manifest 只声明 `requiredSecrets` setup requirement；值与 credential-file path 只由 Host 在 invocation fence 后注入。
- finite Skill 是 App-owned 静态有界 recipe：固定 exact steps/DAG/call limits，不具备 ReAct、动态发现或 Subagent 权限。
- INLINE 只向当前 ContextPack 注入有界内容；FORK 走 ITEM-17 子任务，仅回传摘要/ResultResourceRef。

不纳入：插件商店、Skill UI、任意 shell 安装脚本、由 Skill 扩大 sandbox/approval。

## 依赖

- ITEM-06：ExactRef、registry、CAS、稳定列表。
- ITEM-07：AgentStartInput 的 skillRefs/skillIntents 冻结。
- ITEM-11：ContextPack、ignore、预算与指令来源。
- ITEM-12：权限求交、硬拒绝与 Host enforcement。
- ITEM-15：可选 Hook 引用，但 Skill 不能直接执行 hook。
- ITEM-17：FORK、权限子集与父子结果边界。
- ITEM-22 消费 Skill exact refs 进行 Plugin 打包。

## 可执行 Actions

| Action | 工作 | 未来文件落点 | 验收证据 |
|---|---|---|---|
| SUMMARY-ITEM-20-001 | 冻结 SkillManifest、SkillSnapshot、InvocationMode、TriggerPolicy | packages/sdk/src/skill/domain/skill.ts | schema golden tests |
| SUMMARY-ITEM-20-002 | 定义 SkillRepository、SkillSourcePort、SkillPackFetchPort | packages/sdk/src/skill/ports/*.ts | port contract tests |
| SUMMARY-ITEM-20-003 | 实现唯一 registry writer 与 exact-version CRUD | packages/sdk/src/skill/application/skill-registry.ts | CRUD/CAS tests |
| SUMMARY-ITEM-20-004 | 实现只读 discovery、ignore 合并、冲突诊断与 content hash | packages/sdk/src/skill/application/skill-discovery.ts | hostile tree fixtures |
| SUMMARY-ITEM-20-005 | 实现 prepare/accept intent，accept 前重读内容并复验 hash、权限与依赖 | packages/sdk/src/skill/application/skill-intent-service.ts | stale intent tests |
| SUMMARY-ITEM-20-006 | 实现 INLINE 参数替换/预算注入及 FORK 调度 adapter | packages/sdk/src/skill/application/skill-invoker.ts | AC-17 parent-context test |
| SUMMARY-ITEM-20-010 | 实现 finite recipe validator/runner：exact steps、typed bindings、limits、per-step Effect/recovery | packages/sdk/src/skill/application/finite-skill-runner.ts | bounded DAG、crash resume、unknown-stop tests |
| SUMMARY-ITEM-20-007 | P1 git pack fetch 使用 Host network、固定 commit 与内容寻址 cache | packages/sdk/src/skill/adapters/git-skill-pack-source.ts | redirect/auth/ref drift tests |
| SUMMARY-ITEM-20-008 | 暴露 runtime.skills 与子路径，并接入 composition | packages/sdk/src/public/skill.ts、packages/sdk/src/composition/skill.ts | API report/exports test |
| SUMMARY-ITEM-20-009 | 建立 deterministic source/mock、FORK fake 与 crash points | packages/sdk/src/testing/skill.ts | Runtime/Mock parity |

## 测试与失败注入

未来测试落点：

- packages/sdk/test/skill/skill-registry.test.ts
- packages/sdk/test/skill/skill-discovery.contract.test.ts
- packages/sdk/test/skill/skill-intent.test.ts
- packages/sdk/test/skill/skill-inline-fork.test.ts
- packages/sdk/test/skill/finite-skill.test.ts
- packages/sdk/test/skill/skill-pack-fetch.test.ts
- packages/sdk/test/skill/skill-mock-parity.test.ts
- packages/sdk/test/public/skill-api-report.test.ts

失败注入包含 manifest 破损、symlink 越 root、ignore 冲突、hash 漂移、git ref 漂移、FORK 创建后崩溃、超时、并发更新与父子取消竞态。

## 退出门

- 所有调用使用 ExactRef 或已 prepare 的 intent；不存在 silent latest。
- Skill 有效权限为当前调用与各 ceiling 的交集子集（允许相等），硬拒绝无法被 manifest、Plugin 或 Hook 覆盖。
- `invoke-skill` 只调用 ITEM-20 primary service；model_only 姿态下 Tool/catalog/prompt 同步隐藏。
- AC-17 证明 FORK 原始 transcript/大结果不进入父 messages，只回摘要或 ResultResourceRef。
- SK-07 证明 finite Skill 无法动态追加步骤/能力，崩溃按 step receipt 恢复，unknown Effect 立即停止。
- 发现/inspect 过程零代码执行；git pack 锁定 commit、来源与许可元数据。
- Runtime/Mock 同合同，API Report 和 tarball 扫描通过且无 Adeptify path/runtime dependency。

## 冻结执行规范

本节替代原依赖/Actions/测试摘要作为唯一派发依据；finite、INLINE、FORK 与 P1 git pack 分开验收。

### 精确前置 Contract

- `CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-004`、`CTR-ITEM-04-005`、`CTR-ITEM-04-006`、`CTR-ITEM-04-007`：Operation/event/ResultResource/recovery。
- `CTR-ITEM-03-004`、`CTR-ITEM-03-007`、`CTR-ITEM-04-008`、`CTR-ITEM-04-011`、`CTR-ITEM-08-002`、`CTR-ITEM-08-003`、`CTR-ITEM-08-006`：exact Call/Run/Turn/lane availability、retry linkage 与 read-only replay；仅供 intent/context/FORK 消费。
- `CTR-ITEM-05-001`、`CTR-ITEM-05-004`、`CTR-ITEM-05-005`、`CTR-ITEM-05-006`、`CTR-ITEM-05-007`：typed Contract/Product Function/harness。
- `CTR-ITEM-06-001`、`CTR-ITEM-06-002`、`CTR-ITEM-06-003`、`CTR-ITEM-06-004`、`CTR-ITEM-06-005`、`CTR-ITEM-06-006`、`CTR-ITEM-06-007`：registry/CAS/freeze/attachment/conformance。
- `CTR-ITEM-07-001`、`CTR-ITEM-07-002`、`CTR-ITEM-07-004`：Start resolution 与 owner/run-bound intent。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：canonical Effect/recovery/consumer/version。
- `CTR-ITEM-11-001`、`CTR-ITEM-11-002`、`CTR-ITEM-11-003`、`CTR-ITEM-11-004`、`CTR-ITEM-11-005`、`CTR-ITEM-11-009`、`CTR-ITEM-11-010`：ContextPack/ignore/compaction/consumer/version。
- `CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-004`、`CTR-ITEM-12-005`、`CTR-ITEM-12-008`、`CTR-ITEM-12-009`、`CTR-ITEM-12-010`：permission/Host/Mock/version。
- `CTR-ITEM-13-005`、`CTR-ITEM-13-007`、`CTR-ITEM-13-009`：Host-only secret binding/injection 与安全 receipt/error。
- `CTR-ITEM-14-001`、`CTR-ITEM-14-002`、`CTR-ITEM-14-003`、`CTR-ITEM-14-004`、`CTR-ITEM-14-005`、`CTR-ITEM-14-008`、`CTR-ITEM-14-009`、`CTR-ITEM-14-010`、`CTR-ITEM-14-011`、`CTR-ITEM-14-012`：Tool exact binding/broker/Effect/scheduler/resource/error/consumer/version。
- `CTR-ITEM-15-001`、`CTR-ITEM-15-009`、`CTR-ITEM-15-010`：optional exact Hook refs；Skill 不执行 handler。
- `CTR-ITEM-17-001`、`CTR-ITEM-17-002`、`CTR-ITEM-17-003`、`CTR-ITEM-17-004`、`CTR-ITEM-17-005`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010`：FORK child/result/consumer/version。
- finite MCP step 另依赖 `CTR-ITEM-21-005`、`CTR-ITEM-21-007`、`CTR-ITEM-21-008`、`CTR-ITEM-21-009`。

### owner 与 deny

ITEM-20 独占 `packages/sdk/src/skill/**`、`packages/sdk/src/public/skill.ts`、`packages/sdk/src/composition/skill-module.ts`、`packages/sdk/src/testing/skill-test-kit.ts`、`packages/sdk/test/item-20/**`。Plugin/Tool/Context/Subagent/MCP/Effect 仅通过 exact refs 与 ports；shared root export 由 ITEM-01 owner。

Deny：共享真相源、其他 Item owner、安装/执行任意 shell、mutable branch/tag runtime、Skill 自注册 Hook/Tool、动态 finite step/ReAct、raw transcript/path/credential、全量 eager resource loading、继承父进程 secret/env、未登记 vendor。

### 稳定 fixtures

| ID | Path | Source/sensitivity/license | 验收测试 |
|---|---|---|---|
| `FX-ITEM-20-001` | `packages/sdk/test/item-20/fixtures/manifest-v1.json` | hand-authored；无敏感；project-owned | manifest/semantic version/revision/permissions closed validation |
| `FX-ITEM-20-002` | `packages/sdk/test/item-20/fixtures/hostile-tree-v1.json` | synthetic tree；path canary | ignore precedence、symlink/device/oversize deny、discovery executes=0 |
| `FX-ITEM-20-003` | `packages/sdk/test/item-20/fixtures/intent-drift-v1.json` | synthetic exact refs | owner/run/content/args/permission/expiry 全复验 |
| `FX-ITEM-20-004` | `packages/sdk/test/item-20/fixtures/arguments-v1.json` | canonical JSON vectors | `$ARGUMENTS` zero/one token、JCS JSON text、unused/multiple token errors |
| `FX-ITEM-20-005` | `packages/sdk/test/item-20/fixtures/inline-fork-v1.json` | synthetic content/output canary | INLINE bounded untrusted fragment；FORK 唯一 child、父无 raw transcript |
| `FX-ITEM-20-006` | `packages/sdk/test/item-20/fixtures/finite-dag-v1.json` | synthetic ProductFunction/Tool/MCP refs | static DAG/binding/limits/onError/compensation exact oracle |
| `FX-ITEM-20-007` | `packages/sdk/test/item-20/fixtures/finite-crash-v1.json` | generated crash schedule | committed step 不重放；unknown Effect 后续/compensation calls=0 |
| `FX-ITEM-20-008` | `packages/sdk/test/item-20/fixtures/git-pack-v1.json` | synthetic provenance/license/redirect | immutable commit only；auth/ref drift/Host unavailable fail closed |
| `FX-ITEM-20-009` | `packages/sdk/test/item-20/fixtures/invoke-skill-tool-v1.json` | synthetic exact refs/intents/permissions | exact ref/intent、stale/other-run、model_only hidden、permission equality/narrowing、INLINE/FORK/finite outcomes |
| `FX-ITEM-20-010` | `packages/sdk/test/item-20/fixtures/progressive-disclosure-v1.json` | synthetic index/tree/resources；path/content canary | bounded listIndex/view/readResource、frozen index、stale/undeclared/hidden/越root零 publish |
| `FX-ITEM-20-011` | `packages/sdk/test/item-20/fixtures/required-secrets-v1.json` | synthetic requirement/binding statuses；secret canary | environment/credential-file Host-only injection；missing/stale/mismatch零 dispatch；全投影零 secret/path |

全部 fixture 为 project-owned synthetic data；`git-pack-v1` 只含虚构 URL/commit/license metadata，不复制第三方包内容或 credential。

### 原子 Actions

| Action | Input | 单一 output/owner | Deny/failure/handoff |
|---|---|---|---|
| `ACT-ITEM-20-001` | `CTR-ITEM-20-001`、`CTR-ITEM-20-002`、`CTR-ITEM-20-003`、`CTR-ITEM-20-004`、`CTR-ITEM-20-005`、`CTR-ITEM-20-006`、`CTR-ITEM-20-007`、`CTR-ITEM-20-008`、`CTR-ITEM-20-009`、`CTR-ITEM-20-010`、`FX-ITEM-20-001`、`FX-ITEM-20-004`、`FX-ITEM-20-006` | `packages/sdk/src/skill/domain/types.ts`、`packages/sdk/src/skill/domain/reducer.ts`、`packages/sdk/src/skill/domain/validator.ts`；ITEM-20 | 无 I/O；version/argument/finite语义变化 contract_review |
| `ACT-ITEM-20-002` | `ACT-ITEM-20-001`、`CTR-ITEM-02-001`、`CTR-ITEM-02-004`、`CTR-ITEM-06-006`、`CTR-ITEM-12-002` | `packages/sdk/src/skill/ports/skill-repository.ts`、`packages/sdk/src/skill/ports/skill-source.ts`、`packages/sdk/src/skill/ports/skill-pack-fetch.ts`、`packages/sdk/src/skill/ports/finite-skill-runner.ts`；ITEM-20 | 无 executable source/raw filesystem/network handle |
| `ACT-ITEM-20-003` | `ACT-ITEM-20-001`、`ACT-ITEM-20-002`、`CTR-ITEM-06-001`、`CTR-ITEM-06-002`、`CTR-ITEM-06-003`、`FX-ITEM-20-001` | `packages/sdk/src/skill/application/skill-registry.ts`；ITEM-20 | CAS commit 前零写；snapshot immutable；event可补发 |
| `ACT-ITEM-20-004` | `ACT-ITEM-20-002`、`CTR-ITEM-11-003`、`CTR-ITEM-11-004`、`FX-ITEM-20-002` | `packages/sdk/src/skill/application/skill-discovery.ts`；ITEM-20 | 只读、零执行/注册；partial scan 返回 diagnostics 不冒充完整 |
| `ACT-ITEM-20-005` | `ACT-ITEM-20-003`、`ACT-ITEM-20-004`、`CTR-ITEM-07-001`、`CTR-ITEM-07-004`、`CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`FX-ITEM-20-003` | `packages/sdk/src/skill/application/skill-intent-service.ts`；ITEM-20 | accept 前重读全部 hash/owner/run；stale 零 invocation |
| `ACT-ITEM-20-006` | `ACT-ITEM-20-005`、`CTR-ITEM-11-001`、`CTR-ITEM-11-002`、`CTR-ITEM-17-001`、`CTR-ITEM-17-005`、`FX-ITEM-20-004`、`FX-ITEM-20-005` | `packages/sdk/src/skill/application/skill-inline-invoker.ts`、`packages/sdk/src/skill/application/skill-fork-invoker.ts`；ITEM-20 | INLINE commit 前 cancel 零注入；FORK commit unknown 对账、不建第二 child |
| `ACT-ITEM-20-007` | `CTR-ITEM-20-010`、`CTR-ITEM-05-001`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-14-003`、`CTR-ITEM-14-004`、`FX-ITEM-20-006`、`FX-ITEM-20-007` | `packages/sdk/src/skill/application/finite-skill-validator.ts`、`packages/sdk/src/skill/application/finite-skill-runner.ts`；ITEM-20 | static exact steps；每副作用走 canonical Effect；unknown 立即 reconcile |
| `ACT-ITEM-20-008` | `CTR-ITEM-20-005`、`CTR-ITEM-20-008`、`CTR-ITEM-20-010`、`CTR-ITEM-12-002`、`FX-ITEM-20-008` | `packages/sdk/src/skill/adapters/git-skill-pack-source.ts`；ITEM-20 | Host network only、resolve 后 exact commit；不阻塞 P0 |
| `ACT-ITEM-20-009` | `ACT-ITEM-20-003`、`ACT-ITEM-20-004`、`ACT-ITEM-20-005`、`ACT-ITEM-20-006`、`ACT-ITEM-20-007`、`ACT-ITEM-20-008` | `packages/sdk/src/public/skill.ts`、`packages/sdk/src/composition/skill-module.ts`；ITEM-20 | public 无 source/runner repository；P1 unavailable 显式 |
| `ACT-ITEM-20-010` | `ACT-ITEM-20-009`、`CTR-ITEM-20-006`、`CTR-ITEM-20-007`、`FX-ITEM-20-001`、`FX-ITEM-20-002`、`FX-ITEM-20-003`、`FX-ITEM-20-004`、`FX-ITEM-20-005`、`FX-ITEM-20-006`、`FX-ITEM-20-007`、`FX-ITEM-20-008` | `packages/sdk/src/testing/skill-test-kit.ts`、`packages/sdk/test/item-20/{domain,registry,discovery,intent,inline-fork,finite,finite-recovery,git-pack,parity,redaction}.test.ts`、`packages/sdk/test/item-20/completion.test.ts`；ITEM-20 | Mock 不虚报 network/OS isolation；AC-17/finite/crash/API/scan 后交 维护者 |
| `ACT-ITEM-20-011` | `SK-14`、`CTR-ITEM-20-001/004/009/011`、`CTR-ITEM-14-014`、`CTR-ITEM-11-011`、`FX-ITEM-20-009` | `packages/sdk/src/skill/application/invoke-skill-tool-target.ts`、`packages/sdk/test/item-20/invoke-skill-tool.test.ts`；ITEM-20 | exact ref/intent only；model_only 同步隐藏；权限不扩大；ITEM-14 只写 adapter |
| `ACT-ITEM-20-012` | `CTR-ITEM-20-001/002/003/005/008/012`、`CTR-ITEM-04-004/007`、`CTR-ITEM-13-013`、`FX-ITEM-20-002/010` | `packages/sdk/src/skill/application/skill-index-service.ts`、`packages/sdk/src/skill/application/skill-resource-service.ts`、`packages/sdk/src/skill/ports/skill-resource-read.ts`、`packages/sdk/test/item-20/progressive-disclosure.test.ts`；ITEM-20 | list/view 零正文；read 仅 declared root→opaque staging；stale/hidden/越界零 publish/execute；不得目录 glob |
| `ACT-ITEM-20-013` | `CTR-ITEM-20-003/004/008/013`、`CTR-ITEM-13-005/007/009`、`FX-ITEM-20-011` | `packages/sdk/src/skill/domain/secret-requirement.ts`、`packages/sdk/src/skill/application/skill-secret-setup.ts`、`packages/sdk/test/item-20/required-secrets.test.ts`；ITEM-20 | public 只 requirement/status；Host fence 后注入；missing/stale/mismatch 零 invocation/effect/child/process；不得读回 binding/value/path |

### 精确验证

| ID | argv | cwd | timeout | exit | proves/evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-20-001` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-20/domain.test.ts","packages/sdk/test/item-20/registry.test.ts","packages/sdk/test/item-20/discovery.test.ts","packages/sdk/test/item-20/intent.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-20-001`、`CTR-ITEM-20-002`、`CTR-ITEM-20-003`、`CTR-ITEM-20-004`、`CTR-ITEM-20-005`、`CTR-ITEM-20-006`、`CTR-ITEM-20-007`、`CTR-ITEM-20-008`；`BEH-ITEM-20-001`、`BEH-ITEM-20-002`、`BEH-ITEM-20-003`、`BEH-ITEM-20-004`、`BEH-ITEM-20-005`、`BEH-ITEM-20-006`、`BEH-ITEM-20-007`、`BEH-ITEM-20-008`；Git/CI test result |
| `VAL-ITEM-20-002` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-20/inline-fork.test.ts","packages/sdk/test/item-20/finite.test.ts","packages/sdk/test/item-20/finite-recovery.test.ts"]` | `/Users/yijunwang/code/prologue` | 360s | `[0]` | `CTR-ITEM-20-004`、`CTR-ITEM-20-009`、`CTR-ITEM-20-010`；`BEH-ITEM-20-004`、`BEH-ITEM-20-009`、`BEH-ITEM-20-010`、`BEH-ITEM-20-011`、`BEH-ITEM-20-012`、`BEH-ITEM-20-014`；Git/CI test result |
| `VAL-ITEM-20-003` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-20/git-pack.test.ts","packages/sdk/test/item-20/parity.test.ts","packages/sdk/test/item-20/redaction.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-20-003`、`CTR-ITEM-20-005`、`CTR-ITEM-20-006`、`CTR-ITEM-20-008`；`BEH-ITEM-20-002`、`BEH-ITEM-20-005`、`BEH-ITEM-20-006`、`BEH-ITEM-20-007`、`BEH-ITEM-20-008`、`BEH-ITEM-20-013`；Git/CI test result |
| `VAL-ITEM-20-004` | `["corepack","pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | `/Users/yijunwang/code/prologue` | 120s | `[0]` | public/port/API types；Git/CI test result |
| `VAL-ITEM-20-005` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-20/invoke-skill.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-20-011`；`BEH-ITEM-20-015`；`SK-14` exact ref、schema/canonical args、recursion/cycle limits、provenance、child capability narrowing | Git/CI test result |
| `VAL-ITEM-20-006` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-20/progressive-disclosure.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-20-012`；`BEH-ITEM-20-016`；bounded index/view/resource、frozen fingerprint、Host staging、zero eager body/execute | Git/CI test result |
| `VAL-ITEM-20-007` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-20/required-secrets.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-20-013`；`BEH-ITEM-20-017`；Host-only injection、setup-required、wrong-owner/stale/deny、zero secret/path projection | Git/CI test result |

### 失败与交接

Registry commit 前可 abort；已发布 snapshot 不原地 rollback。Discovery/index/view/intent staging 失败零注册/调用，resource staging 未 publish 可丢弃。INLINE commit 后重复只 replay；FORK/finite side effect dispatch unknown 不补偿、不重放，进入 `reconciliation-required`。Host secret injection dispatch 后 unknown 只按 exact attempt receipt 对账，禁止以父进程 env 重试。git cache 可清理未发布 blob，已发布 commit snapshot immutable。manifest/version/argument/permission/Effect/public/Port变更立即 `contract_review`。

执行者 handoff 必含 scoped diff、fixture digests、全部 VAL receipts、API report、AC-17、finite step/Effect recovery、progressive disclosure call/byte counters、Host-only secret canary scan、license/provenance、Runtime/Mock parity、tarball/dependency/redaction scan、无未决问题；维护者复核。WO 设计未完成时不开始实现。

### Nexus capability mine / 缺口修正

| Nexus evidence family | Disposition | Canonical target / 修正 |
|---|---|---|
| Skill discovery/intent/permission | `reshape` | `CTR-ITEM-20-001`、`CTR-ITEM-20-002`、`CTR-ITEM-20-003`、`CTR-ITEM-20-004`、`CTR-ITEM-20-005`、`CTR-ITEM-20-006`、`CTR-ITEM-20-007`、`CTR-ITEM-20-008`、`CTR-ITEM-20-009`；owner/run-bound intent、hash/permission复验、零发现执行 |
| finite Skill | `reshape` | `CTR-ITEM-20-010`、`BEH-ITEM-20-009`、`BEH-ITEM-20-010`、`BEH-ITEM-20-011`、`BEH-ITEM-20-012`；静态 exact DAG、typed binding、canonical Effect/recovery |
| full package INLINE/FORK | `reshape` | `CTR-ITEM-20-004`、`CTR-ITEM-20-009`、`CTR-ITEM-20-010`；bounded Context/FORK envelope、父无 raw transcript |
| Run/Turn-bound retry/replay/lane input | `reshape` | `CTR-ITEM-03-004`、`CTR-ITEM-03-007`、`CTR-ITEM-04-008`、`CTR-ITEM-04-011`、`CTR-ITEM-08-002`、`CTR-ITEM-08-003`、`CTR-ITEM-08-006` → `BEH-ITEM-20-014`；Skill 不建立执行/lane 第二 owner |
| Progressive disclosure / required secrets | `reshape` | `CTR-ITEM-20-012/013`、`BEH-ITEM-20-016/017`；只暴露安全 index/manifest projection/ResultResource refs，secret 仅 Host 注入 |

只排除 Nexus Skill 市场/UI、产品内置内容与 Shell 安装 wiring；finite/full package runtime/provenance/permission/recovery 不能 drop。

## ACT-ITEM-20-011 — M3 invoke-skill target

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-20-011` | `CTR-ITEM-20-062` M3 invoke-skill thin target | 24-015 + 20-014 done → `ready/done/accepted`（Contract `ACCEPT 0/0/4`，implementation `ACCEPT 0/0/2`）→ 14-013 / 01-027 |

ITEM-20保留 thin target 的唯一owner。不执行 runner、不建 child/Effect。ITEM-14 后继写 Tool adapter。
