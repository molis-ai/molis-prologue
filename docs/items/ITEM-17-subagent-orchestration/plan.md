# ITEM-17 Subagent 与编排计划

本文件定义交付方法；实时状态、目标里程碑和关闭证据只以 ../../development/ssot.md 为准。

## 1. 目标

提供独立上下文、独立预算和父权限交集子集（允许相等）的 Subagent；与 TaskBoard assignment、Session wait/control、Worker lease、Branch/Fork、Refinement、Synthesis 和 P1 同工程并行统一编排，父 Agent 只消费有界 summary、structured result、evidence 和 resource refs。协作拓扑由 frozen `collaboration-orchestration` strategy 可替换，实际 Subagent/TaskBoard/Session/Effect 状态机仍归 canonical owners。

## 2. 范围

P0 包含 spawn/list/cancel Subagent、权限岛、独立 context、TaskBoard assignment、`waitAny/waitAll`、Session list/create/archive 和无上下文继承的 fork。P1 包含 Worker claim/lease、Intervention、Branch/Side Session、Synthesis、detached/full refinement、`all/anchored` fork 继承、多 Agent 并行与可插拔 collaboration strategy。GoalPlanner/TaskPlanner归ITEM-09；ITEM-17只消费已提交TaskBoard与exact Goal binding，不能改Goal或Task DAG。

ITEM-17 也是 child/Subagent `ExactRef<"subagent-run">` state、durable `ParentLink` 与 authoritative current permission binding 的既有 owner。每个可执行 child context 恰有一个 current `ExactRef<"permission-snapshot">`；该 mutable relation 必须内嵌同一 `subagent-run` aggregate/mutation owner，并以独立 relation revision 线性化 initial attach 或显式 narrowing replace。ITEM-12 仍唯一拥有 immutable snapshot value/hash/content，ITEM-07 只拥有 composition/requested narrowing selection，ITEM-08 只拥有 root `agent-run` binding，ITEM-20 只拥有 Skill mode，ITEM-10 只消费 verified hash；这些 owner 都不能成为 child current 的第二 writer。

不包含远程云 sandbox、多人 channel/team scope、产品编排 UI。

## 3. 契约依赖

- ITEM-08：Agent loop/control/event/budget。
- ITEM-07：authoritative composition locator与child requested narrowing selection；不发布candidate、不写current relation。
- ITEM-09：TaskBoard、Plan/mode。
- ITEM-11：ContextPack、branch summary。
- ITEM-12：权限求交与 sandbox。
- ITEM-14：Tool scheduler/observations。
- ITEM-20：逐 execution mode 决定 INLINE/FORK/finite/standalone 如何消费 root/child context；不写 ITEM-17 current relation。
- Character 指定由 ITEM-18 完成；无 Character 时必须支持 default executor。

## 4. 待冻结决策

D-10 推荐 P0 允许可串行的多 Character/Subagent，真正同工程并行为 P1。实现不得为了“看似多 Agent”在 P0 暗开无约束并行。

## 5. 未来文件落点

| 职责 | 文件 |
|---|---|
| orchestration domain | packages/sdk/src/agent/domain/subagent.ts、assignment.ts、worker-lease.ts、branch.ts |
| application | packages/sdk/src/agent/application/subagent-service.ts、worker-service.ts、synthesis-service.ts |
| scheduler | packages/sdk/src/agent/application/agent-scheduler.ts |
| ports | packages/sdk/src/agent/ports/worker-queue-port.ts |
| public facade | packages/sdk/src/public/agent/subagents.ts |
| Mock | packages/sdk/src/testing/mock-subagent-runtime.ts、mock-worker-queue.ts |
| tests | packages/sdk/test/item-17/ |

## 6. Actions

| Action | 工作 | 产出 | 验证 |
|---|---|---|---|
| SUMMARY-ITEM-17-001 | 定义 SubagentRun、Assignment、ParentLink、budget 与状态机 | domain/types | state/transition tests |
| SUMMARY-ITEM-17-002 | 实现 capability island `⊆` 验证和 frozen resolution | application | property tests：子集单调、允许相等、越权拒绝 |
| SUMMARY-ITEM-17-003 | 实现 spawn/list/cancel、TaskBoard 关联和 parent result envelope | service/facade | P0 end-to-end fixture |
| SUMMARY-ITEM-17-004 | 实现独立 ContextPack 与 summary/resource-only 回传 | context integration | 大输出不进入父 messages |
| SUMMARY-ITEM-17-005 | 实现 Worker claim/lease/reclaim 与 resumability classifier | P1 queue | crash/lease/idempotency tests |
| SUMMARY-ITEM-17-006 | 实现 Branch/Intervention/Synthesis 和稳定合并顺序 | P1 services | fork/synthesis fixtures |
| SUMMARY-ITEM-17-007 | 实现同工程并行的 budget/resource coordination | P1 scheduler | races、mutation conflict、cancel tests |
| SUMMARY-ITEM-17-008 | 建 Mock parity、consumer example、redaction/audit | testing/docs | AC-11/17、API Report |

建议实现命令：

    pnpm --filter @prologue/sdk test -- item-17
    pnpm --filter @prologue/sdk test:contract -- subagent-orchestration
    pnpm --filter @prologue/sdk test:stress -- subagent

## 7. 测试矩阵

- capability/tool/root/network/budget 逐维 `⊆`（允许等于冻结交集，不得扩大）。
- spawn idempotency、TaskBoard assignment 与 cancel propagation。
- 子上下文隔离和父 summary 上限。
- model/tool/effect 各 crash point 与 worker lease expiry。
- 多 worker claim、并行 child、mutation conflict。
- branch/synthesis 稳定顺序。
- raw child messages/reasoning/path/secret redaction。

## 8. 退出门

- 子 Agent 无法获得父未拥有的任何 capability。
- 父消息中没有子原始 transcript 或大 Tool output。
- P0 可在无 Character/无并行下完成 spawn→work→summary。
- worker 只 reclaim 可证明 resumable 的 Run；unknown effect 阻止自动续跑。
- 并行 child 的文件冲突回到 ITEM-13 queue/Checkpoint，而非 last-write-wins。
- Runtime/Mock parity 与 AC-11/AC-17 证据通过。

## 9. 冻结执行规范

本节替代第 3～6 节摘要作为派发依据。P0 与 P1 必须使用独立 Work Order/evidence；P1 未完成不阻塞 P0，但公开为 unavailable。

### 9.1 精确前置 Contract

- `CTR-ITEM-04-001`、`CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-004`、`CTR-ITEM-04-007`、`CTR-ITEM-04-008`、`CTR-ITEM-04-011`：Session/Operation/event/recovery、retry linkage 与 read-only replay。
- `CTR-ITEM-08-001`、`CTR-ITEM-08-002`、`CTR-ITEM-08-003`、`CTR-ITEM-08-004`、`CTR-ITEM-08-005`、`CTR-ITEM-08-006`：Run/Turn/control/event/budget/loop。
- `CTR-ITEM-09-001`、`CTR-ITEM-09-002`、`CTR-ITEM-09-003`、`CTR-ITEM-09-004`：TaskBoard、assignment、mode。
- `CTR-ITEM-10-001`、`CTR-ITEM-10-002`、`CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-007`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：pending input、canonical Effect、event/consumer/version。
- `CTR-ITEM-11-001`、`CTR-ITEM-11-002`、`CTR-ITEM-11-005`、`CTR-ITEM-11-009`、`CTR-ITEM-11-010`：独立 ContextPack、compaction、consumer/version。
- `CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-004`、`CTR-ITEM-12-005`、`CTR-ITEM-12-008`、`CTR-ITEM-12-009`、`CTR-ITEM-12-010`：权限求交、Host、Mock/version。
- `CTR-ITEM-13-004`、`CTR-ITEM-13-008`、`CTR-ITEM-13-011`：文件 mutation/checkpoint queue consumer。
- `CTR-ITEM-14-002`、`CTR-ITEM-14-003`、`CTR-ITEM-14-005`、`CTR-ITEM-14-008`、`CTR-ITEM-14-011`：Tool broker/scheduler/resource/consumer。
- `CTR-ITEM-24-005`、`CTR-ITEM-24-009`：redaction/evidence。
- `CTR-ITEM-26-015`、`CTR-ITEM-26-018`、`BEH-ITEM-26-014`、`BEH-ITEM-26-017`：P2 ExternalAgentConnector 唯一 port、grant/attestation/unknown/no-product-shell；ITEM-17 只消费。

Character 是 downstream optional adapter：P0 default executor 不依赖 ITEM-18；传入 characterRef 时仅在 ITEM-18 integration Work Order 后启用。

### 9.2 owner、fixtures、deny

ITEM-17 独占 `packages/sdk/src/subagent/**`、`packages/sdk/src/public/agent/subagents.ts`、`packages/sdk/src/testing/subagent-test-kit.ts`、`packages/sdk/test/item-17/**`。不再写通用 `packages/sdk/src/agent/**`。TaskBoard/Run/Context/Tool/Effect/File 只通过 ports/commands 消费。

Deny：共享真相源、其他 Item owner、远程 sandbox/team、consumer UI、直接 child transcript、raw path/secret、未登记 vendor。

| ID | Path | 验收测试 |
|---|---|---|
| `FX-ITEM-17-001` | `packages/sdk/test/item-17/fixtures/capability-lattice-v1.json` | child effective set=`parent ∩ requested ∩ Host/Policy`，允许集合相等但不允许扩大 |
| `FX-ITEM-17-002` | `packages/sdk/test/item-17/fixtures/spawn-result-v1.json` | 一个 assignment/key 对应唯一 child；父只收 bounded envelope |
| `FX-ITEM-17-003` | `packages/sdk/test/item-17/fixtures/cancel-waiting-input-v1.json` | Pending 只由授权 App/parent 经 ITEM-10 响应；cancel/terminal CAS 唯一 |
| `FX-ITEM-17-004` | `packages/sdk/test/item-17/fixtures/worker-lease-crash-v1.json` | reclaim 只允许 resumable 且无 unknown Effect |
| `FX-ITEM-17-005` | `packages/sdk/test/item-17/fixtures/intervention-v1.json` | stale anchor/扩权/terminal 零 mutation；合法 action 单 receipt |
| `FX-ITEM-17-006` | `packages/sdk/test/item-17/fixtures/branch-v1.json` | 独立 lineage；只 promote selected safe refs |
| `FX-ITEM-17-007` | `packages/sdk/test/item-17/fixtures/synthesis-v1.json` | logical order 与三种 failure policy 的 exact oracle |
| `FX-ITEM-17-008` | `packages/sdk/test/item-17/fixtures/redaction-v1.json` | raw transcript/reasoning/tool output/path/secret 零泄漏 |
| `FX-ITEM-17-009` | `packages/sdk/test/item-17/fixtures/external-agent-v1.json` | P2 unavailable/attestation/grant/dispatch-unknown/collect；invoke count、permission subset、bounded envelope exact |
| `FX-ITEM-17-010` | `packages/sdk/test/item-17/fixtures/wait-composition-v1.json` | 1..8 targets、immediate/timeout/cancel/terminal/gap、waitAll 仅重复 waitAny、untrusted output |
| `FX-ITEM-17-011` | `packages/sdk/test/item-17/fixtures/refinement-orchestration-v1.json` | accept/repair/Board-task/blocked、Finalize deny/timeout/crash、无 post-terminal 改写 |
| `FX-ITEM-17-012` | `packages/sdk/test/item-17/fixtures/fork-inheritance-v1.json` | P0 none、P1 all/anchored、stale anchor、禁继承 Pending/grant/secret/root/unknown/attachment |

全部 fixture synthetic/project-owned；`FX-ITEM-17-008` 为 sensitive-test canary，其余无敏感。

### 9.3 原子 Actions

| Action | Input | 单一 output/owner | Deny/failure/handoff |
|---|---|---|---|
| `ACT-ITEM-17-001` | `CTR-ITEM-17-001`、`CTR-ITEM-17-002`、`CTR-ITEM-17-003`、`CTR-ITEM-17-004`、`CTR-ITEM-17-005`、`CTR-ITEM-17-006`、`CTR-ITEM-17-007`、`CTR-ITEM-17-008`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010`、`FX-ITEM-17-001`、`FX-ITEM-17-002` | `packages/sdk/src/subagent/domain/types.ts`、`packages/sdk/src/subagent/domain/reducer.ts`；ITEM-17 | 纯逻辑；状态/identity变化 contract_review |
| `ACT-ITEM-17-002` | `ACT-ITEM-17-001`、`CTR-ITEM-06-006`、`CTR-ITEM-07-001`、`CTR-ITEM-07-004`、`CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-004`、`CTR-ITEM-12-005` | `packages/sdk/src/subagent/application/capability-resolver.ts`；ITEM-17 | `⊆` 校验失败零 child/预算 reservation |
| `ACT-ITEM-17-003` | `ACT-ITEM-17-001`、`CTR-ITEM-04-002`、`CTR-ITEM-04-006`、`CTR-ITEM-08-003`、`CTR-ITEM-09-001`、`CTR-ITEM-09-002`、`CTR-ITEM-09-003` | `packages/sdk/src/subagent/ports/subagent-repository.ts`、`packages/sdk/src/subagent/ports/worker-queue.ts`；ITEM-17 | 禁止 raw store/TaskBoard write handle |
| `ACT-ITEM-17-004` | `ACT-ITEM-17-002`、`ACT-ITEM-17-003`、`FX-ITEM-17-002` | `packages/sdk/src/subagent/application/subagent-service.ts`；ITEM-17 | commit 前失败释放 reservation；commit 后 event 可补发、不建第二 child |
| `ACT-ITEM-17-005` | `ACT-ITEM-17-004`、`CTR-ITEM-08-003`、`CTR-ITEM-10-005`、`FX-ITEM-17-003` | `packages/sdk/src/subagent/application/subagent-control-service.ts`、`packages/sdk/src/subagent/application/subagent-result-service.ts`；ITEM-17 | parent cancel 停新工作；unknown Effect 保持 `reconciliation-required` |
| `ACT-ITEM-17-006` | `ACT-ITEM-17-004`、`ACT-ITEM-17-005`、`CTR-ITEM-11-001`、`CTR-ITEM-11-002`、`CTR-ITEM-11-005`、`FX-ITEM-17-002`、`FX-ITEM-17-008` | `packages/sdk/src/subagent/application/subagent-context-projector.ts`、`packages/sdk/src/subagent/application/subagent-result-projector.ts`；ITEM-17 | 父无权 ref 丢弃并记 gap；不复制 raw transcript |
| `ACT-ITEM-17-007` | `CTR-ITEM-17-006`、`CTR-ITEM-17-007`、`CTR-ITEM-17-010`、`CTR-ITEM-10-005`、`FX-ITEM-17-004` | `packages/sdk/src/subagent/application/worker-lease-service.ts`；ITEM-17 | lost fence 禁提交；unknown 不 reclaim |
| `ACT-ITEM-17-008` | `CTR-ITEM-17-011`、`CTR-ITEM-17-007`、`CTR-ITEM-17-010`、`CTR-ITEM-12-002`、`FX-ITEM-17-005` | `packages/sdk/src/subagent/application/intervention-service.ts`；ITEM-17 | prepare 只读；commit CAS/Policy复验；不可扩权 |
| `ACT-ITEM-17-009` | `CTR-ITEM-17-012`、`CTR-ITEM-17-007`、`CTR-ITEM-17-010`、`CTR-ITEM-11-001`、`CTR-ITEM-11-002`、`FX-ITEM-17-006` | `packages/sdk/src/subagent/application/branch-service.ts`；ITEM-17 | pending approval/credential/root grant/unknown Effect 不复制；promote 失败不回滚 branch |
| `ACT-ITEM-17-010` | `CTR-ITEM-17-013`、`CTR-ITEM-17-007`、`CTR-ITEM-17-010`、`CTR-ITEM-05-001`、`CTR-ITEM-09-003`、`FX-ITEM-17-007` | `packages/sdk/src/subagent/application/synthesis-service.ts`；ITEM-17 | typed output validation 前无 terminal publish；外部 effect=0 |
| `ACT-ITEM-17-011` | `ACT-ITEM-17-007`、`CTR-ITEM-08-003`、`CTR-ITEM-09-001`、`CTR-ITEM-09-002`、`CTR-ITEM-09-003`、`CTR-ITEM-13-003`、`FX-ITEM-17-004` | `packages/sdk/src/subagent/application/subagent-scheduler.ts`；ITEM-17 | 同路径写交 ITEM-13 queue；预算 reservation 失败不 claim |
| `ACT-ITEM-17-012` | `ACT-ITEM-17-004`、`ACT-ITEM-17-005`、`ACT-ITEM-17-006`、`ACT-ITEM-17-007`、`ACT-ITEM-17-008`、`ACT-ITEM-17-009`、`ACT-ITEM-17-010`、`ACT-ITEM-17-011`、`CTR-ITEM-17-008`、`CTR-ITEM-17-009` | `packages/sdk/src/public/agent/subagents.ts`、`packages/sdk/src/composition/subagent-module.ts`、`packages/sdk/src/testing/subagent-test-kit.ts`、`packages/sdk/test/item-17/completion.test.ts`；ITEM-17 | P0 API 对 P1 返回 capability unavailable；Mock 不声称 OS isolation；维护者 验收 |
| `ACT-ITEM-17-013` | P2；`ACT-ITEM-17-004`、`ACT-ITEM-17-005`、`CTR-ITEM-17-014`、`CTR-ITEM-26-015`、`CTR-ITEM-26-018`、`FX-ITEM-17-009` | `packages/sdk/src/subagent/application/external-agent-delegation.ts`、`packages/sdk/test/item-17/external-agent-delegation.test.ts`；ITEM-17 | 只消费 ITEM-26 port；V1 仅 unavailable；不建第二 connector/agent/event owner，不阻塞 P0/P1 |
| `ACT-ITEM-17-014` | `A-41/A-44`、`CTR-ITEM-17-015`、`CTR-ITEM-04-005`、`FX-ITEM-17-010` | `packages/sdk/src/subagent/application/orchestration-wait.ts`、`packages/sdk/test/item-17/wait-composition.test.ts`；ITEM-17 | no waiter store/cursor；1..8 bounded；untrusted data；terminal ≠ correct |
| `ACT-ITEM-17-015` | P1；`A-43`、`CTR-ITEM-17-016`、`CTR-ITEM-08-008`、`CTR-ITEM-09-009`、`CTR-ITEM-15-014`、`FX-ITEM-17-011` | `packages/sdk/src/subagent/application/refinement-orchestrator.ts`、`packages/sdk/test/item-17/refinement-orchestration.test.ts`；ITEM-17 | 不改写 terminal Run；Finalize 是终止前 hook；未装配不伪造 full refinement |
| `ACT-ITEM-17-016` | `A-20/A-44`、`CTR-ITEM-17-017`、`CTR-ITEM-04-001/005`、`FX-ITEM-17-012` | `packages/sdk/src/subagent/application/session-orchestration.ts`、`packages/sdk/test/item-17/session-fork.test.ts`；ITEM-17 | P0 fork=none；P1 all/anchored；不继承 capability/Pending/unknown effect；ITEM-14 薄 adapter |
| `ACT-ITEM-17-017` | Architecture §10、`CTR-ITEM-12-011`、`CTR-ITEM-08-009`、`CTR-ITEM-17-001/004/018`、`BEH-ITEM-17-024～027` | 当前只交付 child current owner correction 与 precise unblock 条件；future product output 尚未冻结 | `subagent-run` 是唯一 child current writer；不签发 snapshot content、不建 latest/shadow mapping；child `agent-run`/ParentLink parent locator、ITEM-07/20 correction 与 exact bounds 未 accepted 前保持 blocked |
| `ACT-ITEM-17-019` | P1；committed TaskBoard/Goal binding、assignments/children/results、budget/capability truth、frozen collaboration strategy | `CollaborationOrchestrationStrategyPortV1` 只产 bounded spawn/wait/cancel/synthesize/complete intents；ITEM-17 services逐条复验并提交 | CTR-ITEM-17-059、CTR-ITEM-09-043/044、CTR-ITEM-01-010 | strategy无repository/effect handle；Task/Goal/child terminal writer不变；restart确定性重算 |

### 9.4 精确验证

| ID | argv | cwd | timeout | exit | proves/evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-17-001` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-17/domain.test.ts","packages/sdk/test/item-17/spawn.test.ts","packages/sdk/test/item-17/context-result.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-17-001`、`CTR-ITEM-17-002`、`CTR-ITEM-17-003`、`CTR-ITEM-17-004`、`CTR-ITEM-17-005`、`CTR-ITEM-17-006`、`CTR-ITEM-17-007`、`CTR-ITEM-17-008`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010`；`BEH-ITEM-17-001`、`BEH-ITEM-17-002`、`BEH-ITEM-17-003`、`BEH-ITEM-17-004`、`BEH-ITEM-17-005`、`BEH-ITEM-17-006`、`BEH-ITEM-17-007`、`BEH-ITEM-17-008`、`BEH-ITEM-17-009`、`BEH-ITEM-17-010`；Git/CI test result |
| `VAL-ITEM-17-002` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-17/cancel-recovery.test.ts","packages/sdk/test/item-17/redaction.test.ts","packages/sdk/test/item-17/parity.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-17-003`、`CTR-ITEM-17-004`、`CTR-ITEM-17-005`、`CTR-ITEM-17-007`、`CTR-ITEM-17-008`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010`；`BEH-ITEM-17-003`、`BEH-ITEM-17-004`、`BEH-ITEM-17-005`、`BEH-ITEM-17-007`、`BEH-ITEM-17-008`、`BEH-ITEM-17-009`、`BEH-ITEM-17-014`、`BEH-ITEM-17-016`；Git/CI test result |
| `VAL-ITEM-17-003` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-17/worker.test.ts","packages/sdk/test/item-17/intervention.test.ts","packages/sdk/test/item-17/branch.test.ts","packages/sdk/test/item-17/synthesis.test.ts"]` | `/Users/yijunwang/code/prologue` | 360s | `[0]` | `CTR-ITEM-17-006`、`CTR-ITEM-17-011`、`CTR-ITEM-17-012`、`CTR-ITEM-17-013`；`BEH-ITEM-17-006`、`BEH-ITEM-17-011`、`BEH-ITEM-17-012`、`BEH-ITEM-17-013`、`BEH-ITEM-17-014`、`BEH-ITEM-17-015`、`BEH-ITEM-17-017`；Git/CI test result |
| `VAL-ITEM-17-004` | `["corepack","pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | `/Users/yijunwang/code/prologue` | 120s | `[0]` | exact public/port types；Git/CI test result |
| `VAL-ITEM-17-005` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-17/external-agent-delegation.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | P2：`CTR-ITEM-17-014`、`CTR-ITEM-26-015`、`CTR-ITEM-26-018`；`BEH-ITEM-17-018`、`BEH-ITEM-26-014`、`BEH-ITEM-26-017`；Git/CI test result |
| `VAL-ITEM-17-006` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-17/wait-composition.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-17-015`；`BEH-ITEM-17-019`、`BEH-ITEM-17-020`；`A-41/A-44/AC-27` waitAny/waitAll、cursor、timeout/cancel、bounded snapshot | Git/CI test result |
| `VAL-ITEM-17-007` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-17/refinement.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | P1：`CTR-ITEM-17-016`、`CTR-ITEM-15-014`；`BEH-ITEM-17-021`；`A-43` default-off、checkpoint resume、cycle/depth/budget limits、no output laundering | Git/CI test result |
| `VAL-ITEM-17-008` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-17/session-fork-handoff.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-17-017`；`BEH-ITEM-17-022`、`BEH-ITEM-17-023`；`A-20/A-44` inheritance whitelist、handoff distinction、no shared mutable context | Git/CI test result |

### 9.5 失败与交接

spawn commit 前释放预算且零 child；commit 后 caller 未收到结果以 assignment/key 对账。cancel/terminal 由 CAS 决胜。Branch/promote/Synthesis 不做跨 Session 假事务；已提交 lineage/receipt 不回滚，失败以新补偿 command 或 gap evidence 表达。identity、权限集合、cancel propagation、waiting-input owner、P1 policy、public/Port 改变立即 `contract_review`。

执行者 handoff 必含 P0/P1 分离 diff、fixture digests、全部 VAL receipts、budget/Effect/recovery matrix、API report、Runtime/Mock parity、无未决问题；维护者复核。WO 设计未完成时不开始实现。

### 9.6 Nexus capability mine / 缺口修正

| Nexus evidence family | Disposition | Canonical target / 修正 |
|---|---|---|
| Subagent/Fork/parent result | `reshape` | `CTR-ITEM-17-001`、`CTR-ITEM-17-002`、`CTR-ITEM-17-003`、`CTR-ITEM-17-004`、`CTR-ITEM-17-005`；补齐 Runtime owner、bounded envelope 与 replay identity |
| Worker claim/reclaim | `reshape` | `CTR-ITEM-17-006` + WorkerFacade/Port；unknown Effect 阻止 reclaim |
| Intervention | `reshape` | `CTR-ITEM-17-011`、`BEH-ITEM-17-011`、`BEH-ITEM-17-014`；补齐 anchor/CAS/permission/waiting-input owner |
| Branch/Side Session/replay | `reshape` | `CTR-ITEM-17-012`、`BEH-ITEM-17-012`、`BEH-ITEM-17-015`；独立 journal/lineage，只 promote selected refs |
| Synthesis | `reshape` | `CTR-ITEM-17-013`、`BEH-ITEM-17-013`；补齐 logical ordering 与 failure policies |
| long-task/retry/restart/event replay | `reshape` | `CTR-ITEM-04-007`、`CTR-ITEM-04-008`、`CTR-ITEM-04-011`、`CTR-ITEM-08-002`、`CTR-ITEM-08-003`、`CTR-ITEM-08-006` → `BEH-ITEM-17-017`；Worker/Branch 不改写旧 Turn/Run identity |
| Local / External Agent connector | `reshape` | ITEM-26 `CTR-ITEM-26-015/018` 唯一 port → ITEM-17 `CTR-ITEM-17-014`、`BEH-ITEM-17-018` consumer；逐能力 grant、attestation、bounded result、unknown reconcile；V1 unavailable |

只排除 Nexus routing/navigation UI、Card/board renderer、Shell worker wiring 与产品 assignment DTO；通用 intervention/fork/replay/worker/synthesis 不能 drop。

### 9.7 Child permission-current owner 与 JIT blocker

`ACT-ITEM-17-017` 先冻结 owner，不提前冻结实现 surface：child/Subagent 的 authoritative context locator 与 current-binding write owner固定为 `ExactRef<"subagent-run">` aggregate；`childSessionRef`、`childOperationRef`、Task assignment、event、receipt，以及未来可能存在的 child `agent-run` 都只是关联事实或消费者，不能各持第二条 current relation。`ParentLink` 必须作为同一 aggregate 的 immutable durable lineage 提交，不能从 TaskBoard/event/live parent latest 反推。

每次 initial attach 或显式 narrowing replace 必须把以下语义前置同时绑定到同一 `subagent-run` CAS：authoritative parent context 的 frozen current snapshot `ref + hash`、与该 ParentLink/assignment 绑定的 child requested narrowing、ITEM-12 已发布且通过 integrity/source/subset preflight 的 candidate，以及 observed child state/current relation。caller hash、ITEM-07 receipt projection、Adeptify `TaskContext` recovery anchor、profile name或latest scan均不能替代。winner只推进独立 relation revision，loser零写；无关 child state/control mutation不推进 relation revision，旧snapshot content继续historical保留。

P0 已有 `spawn depth=1`，因此当前可接受的 lineage 只有 `child subagent-run → root agent-run` 一条边；cycle、第二个 parent 或更深 ancestor 必须fail closed。P1 nested child的exact深度/总节点/overflow vocabulary尚未冻结，不得从Adeptify无跳数上限的TaskBoard遍历推导。ITEM-12只消费由context owner提供的窄before/after read；两次必须观察同一child locator、current ref与relation revision，且无attach/replace/list/latest能力。

当前ITEM-07已把root `AgentResolutionReceipt.ref`收敛为composition locator并移除candidate/current字段，但child requested-narrowing如何与ParentLink/assignment形成authoritative composition binding仍未accepted。其余blocked correction为：ITEM-08冻结root current read；ITEM-17冻结ParentLink到exact parent context的映射；ITEM-08/17冻结可选child `agent-run`与`subagent-run`的一对一生命周期且child `agent-run`无current write；ITEM-20逐mode冻结INLINE继承、FORK消费本Item child、finite/standalone owner；ITEM-12在上述source accepted后冻结exact只读Port/error；如P1允许nested child，再由ITEM-17单独冻结bounded traversal。完成前不冻结DTO/Port版本、relation revision数值范围、stable errors、fixture、产品文件allowlist或validation argv。
