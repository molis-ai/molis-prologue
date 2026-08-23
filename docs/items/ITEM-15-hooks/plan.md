# ITEM-15 Hooks 计划

本文件定义交付方法；实时状态、目标里程碑和关闭证据只以 ../../development/ssot.md 为准。

## 1. 目标

提供不依赖模型记忆的确定性 Hook 总线，覆盖 Tool、Session、用户输入、compaction 和 Subagent 生命周期；Hook 可阻断、改写或注解，但不能提权、吞掉安全拒绝或建立旁路副作用。

## 2. 范围

P0 包含 callback、bounded command Hook，PreToolUse、PostToolUse、PostToolUseFailure、SessionStart、SessionEnd、Stop、StopFailure。P1 扩展 `UserPromptSubmit`、`PreCompact/PostCompact`、`SubagentStart/SubagentStop`、`TaskCreated/TaskCompleted` 和 http/prompt handler；这些能力各有独立 P1 Action/Work Order，不成为 P0 Hook 关闭前置。

不包含 Plugin 打包（ITEM-22）、实际 command 执行（ITEM-13）、Effect 状态机（ITEM-10）。

## 3. 契约依赖

- ITEM-08：Session/Agent lifecycle。
- ITEM-12：permission snapshot、current revalidate 与 policy；Hook declarative capability ceiling 是否进入 snapshot preimage 仍是 ITEM-15 的架构决策门。
- ITEM-14：Tool lifecycle/canonical input。
- command Hook 额外依赖 ITEM-10、ITEM-13。

## 4. 未来文件落点

| 职责 | 文件 |
|---|---|
| Hook domain | packages/sdk/src/hooks/domain/*.ts |
| registry/application | packages/sdk/src/hooks/application/hook-registry.ts、hook-bus.ts |
| handlers | packages/sdk/src/hooks/adapters/*.ts |
| public facade | packages/sdk/src/public/hooks.ts |
| composition | packages/sdk/src/composition/hooks-module.ts |
| Mock | packages/sdk/src/testing/hook-test-kit.ts |
| tests | packages/sdk/test/item-15/ |

## 5. Actions

| Action | 工作 | 产出 | 验证 |
|---|---|---|---|
| SUMMARY-ITEM-15-001 | 定义 event catalog、Hook manifest、filter、ordering、outcome | domain/public types | schema golden |
| SUMMARY-ITEM-15-002 | 实现 register/update/remove/list 与 exact snapshot | registry | CAS/owner/version tests |
| SUMMARY-ITEM-15-003 | 实现确定性串行 HookBus 与 failure policy | application | ordering、block、failure matrix |
| SUMMARY-ITEM-15-004 | 将 PreToolUse rewrite 放在最终 Policy/approval fingerprint 前 | Tool integration | rewrite 后旧 grant 失效测试 |
| SUMMARY-ITEM-15-005 | command Hook 接统一 Effect/Host；限制 timeout/output/capability | adapter | 无旁路命令与 crash-window tests |
| SUMMARY-ITEM-15-006 | 实现 lifecycle integrations 与 P1 handlers port | integrations | Session/compact/subagent fixtures |
| SUMMARY-ITEM-15-007 | 建 Mock parity、consumer callback 示例和 audit/redaction | testing/docs | Contract suite/API Report |

建议实现命令：

    pnpm --filter @prologue/sdk test -- item-15
    pnpm --filter @prologue/sdk test:contract -- hooks
    pnpm --filter @prologue/sdk test:security -- hooks

## 6. 测试重点

- priority、registration sequence、exact snapshot 的稳定顺序。
- block/rewrite/annotation 与多个 Hook 合并。
- pre/post Hook timeout、throw、取消和递归调用。
- command Hook 的 policy/approval/receipt/reconcile。
- Hook 卸载与运行中 frozen snapshot。
- 安全 deny 不被 post Hook 改成成功。
- input/output/error/audit redaction。

## 7. 退出门

- 同一 event 和 snapshot 的 Hook 顺序确定。
- PreToolUse 最终输入必须重新 schema、policy、approval hash。
- Hook 有效权限是当前上下文的子集（`effective ⊆ current`，允许完全相等）；任何维度都不得扩大，hard deny 始终优先。
- command/http 等副作用 handler 不存在 EffectPipeline 旁路。
- 安全拒绝和 reconciliation 状态不可被 Hook 覆盖或吞掉。
- Runtime/Mock parity、消费者示例与全部 failure behavior 通过。

## 8. 冻结执行规范

本节替代第 3～5 节的摘要作为派发依据；摘要不得单独生成 Work Order。Contract version 固定为 `1`，source digest 由派发前 Work Order 记录。

### 8.1 精确前置 Contract

- `CTR-ITEM-03-004`、`CTR-ITEM-03-007`：Model Call canonical event 与 availability/diagnostic truth；ITEM-15 只观察 reasoning/tool/text lane projection。
- `CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-004`、`CTR-ITEM-04-008`、`CTR-ITEM-04-011`：Operation、canonical event/cursor、retry linkage 与 read-only replay。
- `CTR-ITEM-08-002`、`CTR-ITEM-08-003`、`CTR-ITEM-08-004`、`CTR-ITEM-08-006`：Turn continuation、Run control/lifecycle 与 exact Iteration/Call loop truth。
- `CTR-ITEM-09-001`、`CTR-ITEM-09-002`：TaskCreated/TaskCompleted 的唯一 TaskBoard mutation/event truth；Hook 只消费投影。
- `CTR-ITEM-11-005`：PreCompact/PostCompact 的 prepare/commit/receipt truth；Hook 不建立第二 compaction owner。
- `CTR-ITEM-17-001`、`CTR-ITEM-17-003`、`CTR-ITEM-17-005`：Subagent start/stop 与 bounded result 的 exact child truth；Hook 不建立第二 child state。
- `CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-007`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：canonical Effect/approval/state/event/consumer/version。
- `CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-005`、`CTR-ITEM-12-008`、`CTR-ITEM-12-010`：Policy、Host enforcement、Mock 与安全版本。
- `CTR-ITEM-13-005`、`CTR-ITEM-13-007`、`CTR-ITEM-13-011`、`CTR-ITEM-13-012`：command execution/receipt、consumer 与版本。
- `CTR-ITEM-14-001`、`CTR-ITEM-14-002`、`CTR-ITEM-14-003`、`CTR-ITEM-14-009`、`CTR-ITEM-14-011`、`CTR-ITEM-14-012`：Tool manifest/broker/error/consumer/version。
- `CTR-ITEM-24-001`、`CTR-ITEM-24-005`、`CTR-ITEM-24-009`：audit draft、redaction 与 evidence。

### 8.2 文件 owner

ITEM-15 独占 `packages/sdk/src/hooks/**`、`packages/sdk/src/public/hooks.ts`、`packages/sdk/src/composition/hooks-module.ts`、`packages/sdk/src/testing/hook-test-kit.ts`、`packages/sdk/test/item-15/**`。原摘要中的 `packages/sdk/src/agent/**` 不再是写入落点。Tool/Run/Effect/Event owner 文件只由对应 Item 修改；本 Item 产出 `packages/sdk/src/hooks/integration/*.ts` 窄 adapter，由其公开 Contract 注入。

所有 Action deny：`docs/product/requirements.md`、`docs/product/architecture.md`、`docs/items/ITEM-01-repository-governance/roadmap.md`、其他 Item 文档、`packages/sdk/src/{tool,effect,policy,agent/session}/**`、Host/Rust、未登记 vendor 与 consumer 产品代码。共享 export/composition root 由 ITEM-01 owner 合入；本 Item 只写上述 module fragment。

### 8.3 稳定 fixtures

| ID | Path | Source / sensitivity / license | 验收测试 |
|---|---|---|---|
| `FX-ITEM-15-001` | `packages/sdk/test/item-15/fixtures/event-catalog-v1.json` | hand-authored synthetic；无敏感；project-owned | P0 event payload、rewrite allowance、failure policy closed matrix |
| `FX-ITEM-15-002` | `packages/sdk/test/item-15/fixtures/ordering-v1.json` | generated seed `hook-order-v1`；无敏感 | priority→registrationSequence→exact id 全序 |
| `FX-ITEM-15-003` | `packages/sdk/test/item-15/fixtures/pretool-rewrite-v1.json` | hand-authored canonical values；无敏感 | rewrite 后 schema/policy/approval fingerprint 重算，旧 grant 拒绝 |
| `FX-ITEM-15-004` | `packages/sdk/test/item-15/fixtures/lifecycle-replay-v1.json` | synthetic canonical event refs；无敏感 | Session/Stop 重复 delivery 只有一个 Hook receipt |
| `FX-ITEM-15-005` | `packages/sdk/test/item-15/fixtures/post-tool-isolation-v1.json` | scripted success/failure/unknown；无敏感 | post Hook 不改变 Tool/Effect terminal truth或调用次数 |
| `FX-ITEM-15-006` | `packages/sdk/test/item-15/fixtures/handler-crash-v1.json` | generated crash schedule；无敏感 | callback retry-safety、command Effect unknown 与 reconcile 唯一分类 |
| `FX-ITEM-15-007` | `packages/sdk/test/item-15/fixtures/redaction-v1.json` | synthetic canary secret/path；sensitive-test；project-owned | event/error/receipt 零 canary 泄漏 |
| `FX-ITEM-15-008` | `packages/sdk/test/item-15/fixtures/p1-lifecycle-v1.json` | synthetic exact Turn/compaction/child/task refs；无敏感；project-owned | P1 event catalog、causal order、delivery replay、redaction、source unavailable closed matrix |
| `FX-ITEM-15-009` | `packages/sdk/test/item-15/fixtures/http-prompt-handler-v1.json` | synthetic endpoint/model/config refs + secret/cookie canary + crash schedule；sensitive-test；project-owned | exact handler selection、Effect/Policy/Approval、cancel/reconcile、redaction、unavailable/no-fallback |
| `FX-ITEM-15-010` | `packages/sdk/test/item-15/fixtures/subagent-finalize-v1.json` | synthetic child/candidate/evidence refs + crash schedule；project-owned | pre-terminal continue/block/timeout/crash/replay；terminal success gate；SubagentStop 仍 post-only |
| `FX-ITEM-15-034` | `packages/sdk/test/fixtures/item-15/hook-definition-timed.v1.json` | 001 leftover 已 done：DEF 抽出后再钉 timeoutMs 1..120000；不得占用 FX-001～010 / 033 |

Fixture 语义变化必须新增版本文件；不得原地更新 oracle 来适配失败实现。

### 8.4 原子 Actions

| Action | Input / prerequisite | 单一 output 与 owner | Deny / failure / handoff |
|---|---|---|---|
| `ACT-ITEM-15-001` | `CTR-ITEM-15-001`、`CTR-ITEM-15-002`、`CTR-ITEM-15-003`、`CTR-ITEM-15-004` 设计、`FX-ITEM-15-001`、`FX-ITEM-15-002` | 当前已 accepted 的 `packages/sdk/src/hooks/domain/*.ts` 闭集片段及 `packages/sdk/test/item-15/p0/*.test.ts`；ITEM-15 | 当前仓库不存在 `hooks/domain/types.ts`；本 Action 已结束，不把完整 event/snapshot aggregate 反塞回 accepted 切片 |
| `ACT-ITEM-15-016` | `CTR-ITEM-15-002/011/030/031/032/033/034/035/036`、已 accepted event 闭集片段、`CTR-ITEM-02-001`、`CTR-ITEM-04-002/003`、`CTR-ITEM-14-002/003/009`；foreign ITEM-08 + ITEM-04 lifecycle source topology Contract accepted；`CTR-ITEM-15-011` / `ACT-ITEM-15-007` docs-only mapping frozen；`BLOCK-ITEM-15-016-03` closed | `packages/sdk/src/hooks/domain/event-envelope-aggregate.ts` 完整 P0 aggregate/compiler + `packages/sdk/test/item-15/p0/hook-event-envelope-aggregate.test.ts`；ITEM-15 | **设计 blocked**；`BLOCK-ITEM-15-016-01/02` closed，唯一 open=`03` lifecycle canonical source topology；关闭后才能创建 `WO-ITEM-15-016`；compiler 纯 Domain，自己计算 deliveryKey，不 delivery/receipt |
| `ACT-ITEM-15-017` | `CTR-ITEM-15-001`、`CTR-ITEM-15-026`、`CTR-ITEM-15-038`、已 accepted timed definition/snapshot core、`BLOCK-ITEM-15-002-02` 决策 | `packages/sdk/src/hooks/domain/hook-snapshot.ts` 完整 repository snapshot aggregate + `packages/sdk/test/item-15/p0/hook-snapshot-aggregate.test.ts`；ITEM-15 | **设计 blocked**；先冻结 Hook declarative capability ceiling owner/identity 与求交位置；直接 exit=完整 snapshot closed compile result + 组合测试 + architecture 门 accepted，禁止把 `VerifiedPermissionSnapshotV1` 当 capability ceiling |
| `ACT-ITEM-15-002` | `ACT-ITEM-15-016`、`ACT-ITEM-15-017` accepted、`CTR-ITEM-06-006`；`BLOCK-ITEM-15-002-01/02` 已关闭 | `packages/sdk/src/hooks/ports/hook-repository-port.ts`、`hook-handler-port.ts`；ITEM-15 | Port 不补造 aggregate，不接收 raw callback/lease/Host handle；handler 只返回 runtime candidate，validation owner 为后继 HookBus |
| `ACT-ITEM-15-003` | `ACT-ITEM-15-001`、`ACT-ITEM-15-002`、`CTR-ITEM-15-001` | `packages/sdk/src/hooks/application/hook-registry.ts`；ITEM-15 | CAS 前失败零写；commit 后 event 缺失只补 event，不回滚 revision |
| `ACT-ITEM-15-004` | `ACT-ITEM-15-001`、`ACT-ITEM-15-002`、`CTR-ITEM-15-002`、`CTR-ITEM-15-003`、`CTR-ITEM-15-004`、`CTR-ITEM-15-015`、`FX-ITEM-15-002`、`FX-ITEM-15-006` | `packages/sdk/src/hooks/application/hook-bus.ts`；ITEM-15 | 只消费 ACT-016 compiled deliveryKey，禁止重算；own delivery/claim/replay/receipt 与同 key 异 fingerprint 冲突；handler candidate 在其派生 HookReceipt terminal outcome / chain decision commit 前必须经 `classifyHookOutcomeV1`；invalid=`HOOK_OUTPUT_INVALID`、target/new-work dispatch=0、rewrite/annotation apply=0；既有 handler-side Effect 事实保留 |
| `ACT-ITEM-15-005` | `ACT-ITEM-15-004`、`CTR-ITEM-15-005`、`CTR-ITEM-14-002`、`CTR-ITEM-04-003`、`FX-ITEM-15-003` | `packages/sdk/src/hooks/integration/pre-tool-use.ts`；ITEM-15 | own PreToolUse canonical source projection/owner check/gap handoff；调用 ACT-016 compiler；不写 Tool owner，不算 deliveryKey；rewrite 后重算失败则 Tool dispatch=0 |
| `ACT-ITEM-15-006` | `ACT-ITEM-15-004`、`CTR-ITEM-15-012`、`CTR-ITEM-14-003/009`、`CTR-ITEM-04-003`、`FX-ITEM-15-005` | `packages/sdk/src/hooks/integration/post-tool-use.ts`；ITEM-15 | own PostToolUse/Failure source projection/owner check/gap handoff；调用 ACT-016 compiler；不算 deliveryKey；observation-only，原 Tool truth 不回滚 |
| `ACT-ITEM-15-007` | implementation 前置=`ACT-ITEM-15-004`、已冻结的 `CTR-ITEM-15-011` mapping、foreign ITEM-08 + ITEM-04 lifecycle source topology Contract（`CTR-ITEM-08-001/003/006`、`CTR-ITEM-04-002/003`）、`FX-ITEM-15-004` | `packages/sdk/src/hooks/integration/lifecycle-events.ts`；ITEM-15 | docs-only design owner 先冻结 Hook exact cause/status 与 source→Hook mapping；implementation 后置于 ACT-004，读取 accepted CanonicalEvent、做 owner/unavailable/gap handoff并调用 ACT-016 compiler；不算 deliveryKey。08-002/005 仅是 transition candidates，08-004 非 terminal writer，08-008 是否复用尚未裁决，08-007 仅只读投影 |
| `ACT-ITEM-15-008` | `ACT-ITEM-15-004`、`CTR-ITEM-15-006`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`FX-ITEM-15-006` | `packages/sdk/src/hooks/adapters/command-handler.ts`；ITEM-15 | command 只经 canonical EffectPipeline；dispatch unknown=`reconciliation-required`，禁止自动重放 |
| `ACT-ITEM-15-009` | `ACT-ITEM-15-002`、P1 capability gate | `packages/sdk/src/hooks/ports/http-prompt-handler-port.ts`；ITEM-15 | 仅 Port/unavailable fake；不计入 P0 关闭，不实现网络/模型 adapter |
| `ACT-ITEM-15-010` | `ACT-ITEM-15-003`、`ACT-ITEM-15-004`、`ACT-ITEM-15-005`、`ACT-ITEM-15-006`、`ACT-ITEM-15-007`、`ACT-ITEM-15-008`、`ACT-ITEM-15-009` | `packages/sdk/src/public/hooks.ts`、`packages/sdk/src/composition/hooks-module.ts`；ITEM-15 | public 不暴露 callback/handler implementation；共享 root patch 交 ITEM-01 owner |
| `ACT-ITEM-15-011` | `ACT-ITEM-15-010`、`CTR-ITEM-15-008`、`FX-ITEM-15-001`、`FX-ITEM-15-002`、`FX-ITEM-15-003`、`FX-ITEM-15-004`、`FX-ITEM-15-005`、`FX-ITEM-15-006`、`FX-ITEM-15-007` | `packages/sdk/src/testing/hook-test-kit.ts`、`packages/sdk/test/item-15/{domain,registry,hook-bus,pre-tool,post-tool,lifecycle,command-recovery,redaction,parity}.test.ts`；ITEM-15 | Mock 不声称 OS/network/command security；差异即 `contract_review` |
| `ACT-ITEM-15-012` | `ACT-ITEM-15-011`、`CTR-ITEM-15-009`、`CTR-ITEM-15-010`、`CTR-ITEM-15-011`、`CTR-ITEM-15-012` | `packages/sdk/test/item-15/completion.test.ts`；ITEM-15 | unresolved、redaction leak、API drift 任一非空则不交付；获得当前 review scope 授权的 维护者 最终验收 |
| `ACT-ITEM-15-013` | `ACT-ITEM-15-004`、`ACT-ITEM-15-009`、`CTR-ITEM-08-002`、`CTR-ITEM-09-001/002`、`CTR-ITEM-11-005`、`CTR-ITEM-17-001/003/005`、`CTR-ITEM-15-013`、`FX-ITEM-15-008` | `packages/sdk/src/hooks/domain/p1-lifecycle.ts`、`packages/sdk/src/hooks/integration/p1-lifecycle-events.ts`、`packages/sdk/test/item-15/p1-lifecycle.test.ts`；ITEM-15 | P1-only；只消费 canonical refs/cursors；producer unavailable/gap 不合成 event；改变 event vocabulary/order/replay/redaction 即 `contract_review` |
| `ACT-ITEM-15-014` | `ACT-ITEM-15-009`、`ACT-ITEM-15-004`、`CTR-ITEM-03-004`、`CTR-ITEM-05-001/004`、`CTR-ITEM-10-004/005`、`CTR-ITEM-12-001/002/005`、`CTR-ITEM-15-006`、`FX-ITEM-15-009` | `packages/sdk/src/hooks/adapters/http-handler.ts`、`packages/sdk/src/hooks/adapters/prompt-handler.ts`、`packages/sdk/test/item-15/http-prompt-handler.test.ts`；ITEM-15 | P1-only；http/prompt只经canonical network/model Effect链；unavailable/unknown不得callback/command/other endpoint/model fallback或自动重放 |
| `ACT-ITEM-15-015` | P1；`A-43`、`CTR-ITEM-15-014`、`CTR-ITEM-17-016`、`FX-ITEM-15-010` | `packages/sdk/src/hooks/integration/subagent-finalize.ts`、`packages/sdk/test/item-15/subagent-finalize.test.ts`；ITEM-15 | 只在 terminal commit 前 blocking；不改 post-terminal event；unknown 不伪造 continue |

`ACT-ITEM-15-016` 与 `ACT-ITEM-15-017` 是 aggregate 的明确 owner allocation，不是实现授权。两者仅在各自 Contract 稳定后按 JIT 生成一份 WO，不再拆微切片：每个 aggregate 都有独立可观察的 closed compile 成功/稳定错误、复用 accepted 子 validator 的组合测试，以及可独立运行的 architecture 门。016 的 digest/closure/selection 已收口，但 `BLOCK-ITEM-15-016-03` 仍等待 foreign pre-append source Contract 与后续 15-007 docs-only mapping；017 依赖 `BLOCK-ITEM-15-002-02`。未决前均不得标 ready。Action 编号不代表执行顺序，仍按上表 DAG 拓扑入队。

`ACT-ITEM-15-016` 复杂度审查：**当前必须**是一枚 `event-envelope-aggregate.ts` 纯 Domain compiler（独立文件避免 core→child 循环依赖），复用 accepted event 子 validator、验证 closed fields，并作为唯一 owner 计算 deliveryKey；**可以延后**的是 ACT-005/006/007 producer adapter、ACT-004 delivery/replay/receipt、P1 与 public facade；**应当删除**的是第二 DTO/source、双 CAS 假原子、fixture matrix、专用 runner、Host/Port 实现和 adapter 私有 cause/status。除 exact lifecycle source topology Contract 外，新 WO 的独立行为、稳定错误、组合测试与架构门条件已成立；唯一 foreign topology blocker `03` 未关闭，故仍 blocked。

为消除实现 DAG 循环，顺序固定为：foreign ITEM-08 + ITEM-04 lifecycle source topology Contract → `CTR-ITEM-15-011` / `ACT-ITEM-15-007` **docs-only design amendment** → `ACT-ITEM-15-016` → `ACT-ITEM-15-002` → `ACT-ITEM-15-004` → `ACT-ITEM-15-007` implementation。第二步只冻结 integration Contract，不要求最后一步代码或 WO accepted；016 不依赖 15-007 implementation。

`～` 仅表示本 Item 自身已冻结连续 Contract 集；生成 Work Order 时必须展开成逐个 exact CTR ID/version/digest。

### 8.5 精确验证

| ID | argv | cwd | timeout | exit | proves | evidence |
|---|---|---|---:|---|---|---|
| `VAL-ITEM-15-001` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-15/domain.test.ts","packages/sdk/test/item-15/registry.test.ts","packages/sdk/test/item-15/hook-bus.test.ts"]` | `/Users/yijunwang/code/prologue` | 180s | `[0]` | `CTR-ITEM-15-001`、`CTR-ITEM-15-002`、`CTR-ITEM-15-003`、`CTR-ITEM-15-004`；`BEH-ITEM-15-001`、`BEH-ITEM-15-002`、`BEH-ITEM-15-003`、`BEH-ITEM-15-004`、`BEH-ITEM-15-005`、`BEH-ITEM-15-006` | Git/CI test result |
| `VAL-ITEM-15-002` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-15/pre-tool.test.ts","packages/sdk/test/item-15/post-tool.test.ts","packages/sdk/test/item-15/lifecycle.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-15-005`、`CTR-ITEM-15-011`、`CTR-ITEM-15-012`；`BEH-ITEM-15-008`、`BEH-ITEM-15-009`、`BEH-ITEM-15-010`、`BEH-ITEM-15-011`、`BEH-ITEM-15-012` | Git/CI test result |
| `VAL-ITEM-15-003` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-15/command-recovery.test.ts","packages/sdk/test/item-15/redaction.test.ts","packages/sdk/test/item-15/parity.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-15-006`、`CTR-ITEM-15-007`、`CTR-ITEM-15-008`、`CTR-ITEM-15-009`、`CTR-ITEM-15-010`；`BEH-ITEM-15-005`、`BEH-ITEM-15-006`、`BEH-ITEM-15-007`、`BEH-ITEM-15-008`、`BEH-ITEM-15-009`、`BEH-ITEM-15-010`、`BEH-ITEM-15-013`、`BEH-ITEM-15-014`、`BEH-ITEM-15-015`、`BEH-ITEM-15-016` | Git/CI test result |
| `VAL-ITEM-15-004` | `["corepack","pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | `/Users/yijunwang/code/prologue` | 120s | `[0]` | exact public/port/API types | Git/CI test result |
| `VAL-ITEM-15-005` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-15/p1-lifecycle.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-15-013`；`BEH-ITEM-15-017`；HK-04/05/06 catalog/order/replay/redaction/unavailable | Git/CI test result |
| `VAL-ITEM-15-006` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-15/http-prompt-handler.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-15-006`；`BEH-ITEM-15-018`；HK-07b exact handler/Effect/Policy/Approval/cancel/reconcile/redaction/unavailable/no-fallback | Git/CI test result |
| `VAL-ITEM-15-007` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-15/subagent-finalize.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-15-014`；`BEH-ITEM-15-019`、`BEH-ITEM-15-020`；`A-43` final/output verification、bounded repair、fail-closed、replay parity | Git/CI test result |

### 8.6 失败、回滚与交接

- source commit 前失败：不发布 snapshot/receipt；只保留测试日志。CAS commit 后 projection 失败：补投影，不反写 revision。
- Hook handler 外部 dispatch 前可取消；dispatch 后无 durable receipt 时不可回滚，产生 `reconciliation-required` evidence。post/lifecycle observation failure 永不回滚原事实。
- 文件 patch 可由执行者回滚；已提交 registry/data migration 用补偿 revision，不删除历史。安全语义、event catalog、retrySafety、public/Port 变化立即停止并请求 `contract_review`。

### 8.7 Nexus capability mine / 缺口修正

| Nexus evidence family | Disposition | Canonical target / 修正 |
|---|---|---|
| Tool/session/stop lifecycle hooks | `reshape` | `CTR-ITEM-15-002`、`CTR-ITEM-15-003`、`CTR-ITEM-15-004`、`CTR-ITEM-15-005`、`CTR-ITEM-15-006`、`CTR-ITEM-15-011`、`CTR-ITEM-15-012`；补齐 closed event failure policy、delivery idempotency |
| post-tool success/failure observation | `reshape` | `CTR-ITEM-15-012`、`BEH-ITEM-15-012`、`BEH-ITEM-15-013`、`BEH-ITEM-15-014`；补齐 original truth isolation |
| callback/command retry/recovery | `reshape` | retrySafety + HookReceipt/Effect reconcile；补齐 crash 后不可猜测重放 |
| reasoning/tool/text lane + exact Call/Iteration/Run | `reshape` | `CTR-ITEM-03-004`、`CTR-ITEM-03-007`、`CTR-ITEM-04-002`、`CTR-ITEM-08-002`、`CTR-ITEM-08-006` → `BEH-ITEM-15-016`；只消费 availability/partial/unavailable projection，不建立 lane owner |
| user/compaction/subagent/task P1 lifecycle | `reshape` | `CTR-ITEM-15-013`、`BEH-ITEM-15-017`；精确 catalog、source-causal order、delivery replay、redaction 与 unavailable fail-closed，不建立 Prompt/Compaction/Task/Child 第二 owner |
| http/prompt P1 handler | `reshape` | `CTR-ITEM-15-006`、`BEH-ITEM-15-018`；exact endpoint/model/config，统一 Effect/Policy/Approval、cancel/reconcile、无 callback/command/alternate Provider fallback |

只排除 Nexus Hook 配置 UI、toast/Card、Shell wiring 与产品 DTO；通用 lifecycle/ordering/failure/recovery 行为不得以产品退役为由 drop。
