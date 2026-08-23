# WO-ITEM-15-002 技术任务书

> 本页只冻结 Hook repository port 与 handler port 的窄责任边界。当前存在精确的输入 producer / owner blocker，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-15` / `ACT-ITEM-15-002` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |
| 迁移分类 | `借鉴`：沿用 Nexus/Adeptify 的 repository/handler 分层方向，Prologue Contract 重新收口；vendor copy=`0` |

## 当前结论

**当前 HEAD 不能闭合为 implementation-ready。** `CTR-ITEM-06-006` 已关闭 attachment 身份、租约与重启边界；完整 event/snapshot aggregate 已分别分配给 `ACT-ITEM-15-016` 与 `ACT-ITEM-15-017`，但尚未 accepted。016 的 digest owner、P0 fields/bounds/trace 与 event→accepted-validator selection 已冻结，设计仍被 `BLOCK-ITEM-15-016-03` 阻塞：必须先由 foreign ITEM-08 + ITEM-04 冻结 lifecycle canonical source topology，再由 `CTR-ITEM-15-011` / `ACT-ITEM-15-007` 做 docs-only source→Hook mapping，之后才可创建 016 JIT WO。017 还依赖 Hook declarative capability ceiling 的 owner/identity 与 permission snapshot / Effect 求交位置决策。

因此本 WO 只记录稳定责任边界与退出条件，不冻结会与现有 Domain 片段冲突的 TypeScript 签名，不新增兼容类型或第二事实源。

## 1. 功能与目标

本 WO 的目标是为后继 registry 与 HookBus 提供两个窄、可替换且不泄漏 executable 的 Port；当前只允许设计 repository port 与 handler port，不实现 adapter、registry、bus 或 public surface。

### 1.1 复杂度必要性审查

| 分类 | 结论 |
|---|---|
| 当前必须 | 两个 type-only Port：repository 提供 create/CAS/get/list 边界；handler 接收冻结 Hook snapshot 与完整 event envelope，只返回 adapter/runtime candidate。后继 HookBus 复用 accepted `classifyHookOutcomeV1` 才能得到可信 outcome。在 blocker 关闭后补一份 focused contract test。 |
| 可以延后 | registry、HookBus、receipt claim/commit、callback/command adapter、integration、public facade、composition、Runtime/Mock 实现、P1 http/prompt。它们分别由后继 Action 领取。 |
| 应当删除 | 本 WO 内的 Host adapter、持久化实现、callback registry、raw callback/attachment lease/Host handle、可执行 command/network/model handle、深层 export、in-memory repository fake、重试/对账实现。 |

不做本 WO 时，后继 registry 与 bus 缺少可替换边界；但现在强行实现会把未闭合 DTO 写进 Port，随后只能通过破坏性改签名或并存第二套 Hook 类型偿还。当前最小且可回滚的做法是保留阻塞，而不是在 Port 文件内补造 Domain aggregate。

## 2. 必要背景与系统边界

上游 15-001 已验收 Hook definition/snapshot/event 的多份闭集片段，CTR-ITEM-06-006 已验收 process-local attachment registry。当前仓库不存在 plan 旧写的 `hooks/domain/types.ts`；实际 accepted 输出就是现有 `hooks/domain/*.ts` 片段。完整 event aggregate 已分配给 `ACT-ITEM-15-016`，但其 design 仍 blocked，未来 canonical implementation target 是独立 `hooks/domain/event-envelope-aggregate.ts`；完整 snapshot aggregate 已分配给 `ACT-ITEM-15-017` 且同样 blocked。下游消费者是 15-003 registry 与 15-004 HookBus。Port 必须复用 accepted aggregate，不能自行补造，也不能提前实现下游控制流。

## 3. 架构位置与调用链

```text
后继 Hook registry application
  → HookRepositoryPort
  → repository adapter / durable store（后继，非本 WO）
  → frozen Hook snapshot

后继 HookBus application
  → HookHandlerPort
  → callback / command adapter（后继，非本 WO）
  → runtime candidate
  → HookBus classifyHookOutcomeV1
  → validated HookOutcomeV1 或稳定错误
```

## 4. 技术逻辑

- Repository Port 只表达版本化 create、CAS mutation、按 exact ref 读取和有界分页；它不选择存储技术，不实现 cursor、锁、lease、event emission 或 crash recovery。
- Handler Port 只表达一次取消/超时可传播的调用；它不解析 callback attachment，不直接 dispatch command/network/model，也不返回 Provider raw frame。
- Handler Port 是 runtime trust boundary：返回值是 `unknown` candidate，不是已验证 `HookOutcomeV1`。后继 HookBus 在该 candidate 派生的 HookReceipt terminal outcome / chain decision commit 前唯一调用 accepted `classifyHookOutcomeV1({ eventType, outcome: candidate })`；Port/adapter 不复制 validator、不 cast。
- `callbackId` 只是持久化 descriptor。CTR-ITEM-06-006 的 process-local `ExecutableAttachmentRegistry` 由后继 adapter 使用；raw callback、attachment identity/lease 与 Host handle 不得穿过本 Port 的 input/output。
- Repository 并发更新必须由调用方携带 expected revision 并经 CAS；stale 返回稳定错误，禁止 last-write-wins。结果不确定、重试安全与 receipt 对账属于 HookBus/receipt 后继，不在本 WO 实现。

## 5. Contract

### 5.1 目标消费者、Mock 与版本边界

- 真实消费者：后继 `hook-registry.ts` 消费 repository port，后继 `hook-bus.ts` 消费 repository 与 handler port。
- Mock：本 WO 最多冻结与真实 Port 同签名的 compile-time contract double；不得提供内存持久化、callback registry 或声称 Host/OS/command 安全。
- 版本：Port 只能引用已验收的 V1 DTO；不能用无约束 generic、`Record<string, unknown>` 或 port-local duplicate aggregate 绕过 producer blocker。
- 稳定错误来源必须分开：`CTR-ITEM-15-007` 提供 repository 的 `HOOK_VERSION_STALE` / `HOOK_NOT_FOUND`，以及 handler 的 `HOOK_EVENT_UNSUPPORTED` / `HOOK_OUTPUT_INVALID` / `HOOK_TIMEOUT` / `HOOK_HANDLER_UNAVAILABLE` / `HOOK_HANDLER_OUTCOME_UNKNOWN`；Contract 的“扩展错误与版本规则”另提供 `HOOK_CURSOR_INVALID` / `IDEMPOTENCY_CONFLICT` / `HOOK_SNAPSHOT_CORRUPT` 等持久化、分页与重放错误。本 WO 不把扩展码误写成 CTR-007，也不新增错误码，不把 raw cause、正文、绝对路径或 secret 放入错误上下文。

### 5.2 精确 blocker

#### BLOCK-ITEM-15-002-01：完整 Port aggregate 尚未 accepted

**当前证据：**

- `packages/sdk/src/hooks/domain/hook-snapshot.ts` 只提供 `HookSnapshotCoreV1`，并明确拒绝 `definitionFingerprint` 与 `timeoutMs`；
- `packages/sdk/src/hooks/domain/hook-definition-timed.ts` 提供含 `timeoutMs` 的 `HookDefinitionTimedV1`，但明确拒绝 `capabilityIsland`；
- event 源码只提供 core/逐级 ref 闭集，明确拒绝目标 `HookEventEnvelope` 所需的 `deliveryKey`、`resourceRefs` 与 bounded `safeSummary`；
- Item Contract 中的目标 `HookRepositoryPort` / `HookHandlerPort` 却引用完整 `HookSnapshot` 与 `HookEventEnvelope`。当前没有可被两个 Port 直接引用的单一、已验收 V1 aggregate。

**已排除的错误解法：** 不在两个 Port 文件内重组/复制 snapshot 与 event aggregate；不把多个互斥闭集交给 generic；不修改已 accepted 的 15-001 切片来反向迎合 Port。

**明确 owner 与直接 exit：**

- `ACT-ITEM-15-016` / ITEM-15 Domain owner 负责完整 P0 event aggregate；未来 implementation target 是 `packages/sdk/src/hooks/domain/event-envelope-aggregate.ts` 与 `packages/sdk/test/item-15/p0/hook-event-envelope-aggregate.test.ts`，现有 `event-envelope.ts` 只保留 accepted 子 validator。016 的 digest、fields/bounds/trace 与 validator selection 已冻结，但当前是 **design blocked**，不存在 JIT WO：`BLOCK-ITEM-15-016-03` 要求 foreign ITEM-08 + ITEM-04 先冻结 lifecycle canonical source topology，再由 `CTR-ITEM-15-011` / `ACT-ITEM-15-007` 完成 docs-only exact source→Hook mapping。直接 exit：上述 topology 与 mapping accepted 后，016 才创建一份 JIT WO，交付完整 V1 pure compiler、focused composition test 与 architecture 门 accepted；不得先实现或把现有 `event-envelope.ts` 扩成 aggregate。
- `ACT-ITEM-15-017` / ITEM-15 Domain owner 领取完整 repository snapshot aggregate，落在现有 `hook-snapshot.ts` 与一份 aggregate 组合测试。它同样具有独立 compile behavior/组合测试/architecture 门，但显式依赖 `BLOCK-ITEM-15-002-02`；未决前只保留目标，不标 ready。直接 exit：timed definition、`definitionFingerprint`、declarative capability ceiling identity 的完整 V1 type/validator、focused composition test 与 architecture 门 accepted。

本轮只保留 Action owner 与 blocker，不新建 WO 页。016 只有在 `BLOCK-ITEM-15-016-03` 的 foreign topology → 15-007 docs-only mapping 全部关闭后，017 只有在 `BLOCK-ITEM-15-002-02` 关闭后，才各自最多生成一份 JIT WO；不再拆无独立行为的微切片。

#### BLOCK-ITEM-15-002-02：Hook declarative capability ceiling 与求交位置未决

**当前证据：** Item Contract 的 `HookDefinition` 使用未定义的 `CapabilityIsland` 占位符，而 15-001 的 accepted definition/timed definition 明确把它判为 extra。ITEM-12 的 permission snapshot current revalidate / stale 语义已经闭合；`VerifiedPermissionSnapshotV1 { ref, hash }` 是复验结果，不是 Hook declarative ceiling，也不能替代它。

**Owner 与决策边界：** ITEM-15 owner 负责 Hook declarative ceiling 的 shape、exact identity/fingerprint 及其在 Hook snapshot 中的绑定。架构 owner 必须选择它如何参与现有求交：若 Hook contribution 进入 permission snapshot preimage，才需要 ITEM-12 amendment；若不进入，则必须在 canonical Effect authorize/fence 链冻结唯一求交点，不能建立第二 Policy evaluator。ITEM-12 已闭合的 revalidate/current-stale 不重开。

**已排除的错误解法：** 不把 `VerifiedPermissionSnapshotV1` 当 `CapabilityIsland`/authority token；不持久化 approval/grant/raw rule；不默认删除 ceiling；不在 ITEM-15 自造第二求值器。

**直接 exit：** ITEM-15 Contract 冻结 declarative ceiling 的 owner、shape、exact identity/fingerprint、snapshot 绑定与 stale/error 语义；架构 owner 冻结唯一求交位置。仅当选择进入 permission snapshot preimage 时，ITEM-12 对应 amendment 也必须 accepted。随后 017 才能进入 implementation-ready。

## 6. 行为与边界

blocker 关闭后，正常路径只编译 Port shape；invalid/stale/timeout/abort 由消费者按稳定错误处理，Port 本身不吞错、不自动重试。candidate 产生时，handler-side callback/command EffectPipeline 可能已经执行并形成 Effect receipt、unknown 或 reconciliation 事实；这些事实必须保留。handler candidate 必须在其派生 HookReceipt terminal outcome / chain decision commit 前经 HookBus 的 accepted classifier：invalid=`HOOK_OUTPUT_INVALID`，target/new-work dispatch=0，rewrite/annotation apply=0；不得回滚或覆盖既有 handler-side Effect/receipt/unknown/reconciliation，也不得伪称 handler 未执行。后续 failed receipt 只按既有 event failure policy。并发只冻结 CAS 输入语义，不实现锁或 queue；crash/restart 后的 durable recovery、unknown outcome 与 replay 全部交给后继 repository adapter、HookBus 和 receipt owner。

### 6.1 blocker 关闭后的唯一实现范围

允许修改：

- `packages/sdk/src/hooks/ports/hook-repository-port.ts`
- `packages/sdk/src/hooks/ports/hook-handler-port.ts`
- `packages/sdk/test/item-15/p0/hook-ports.test.ts`

禁止修改：

- `packages/sdk/src/hooks/domain/**`、application、adapters、integration、public、composition 与 testing kit；
- `packages/sdk/src/kernel/admin/attachment-registry.ts` 及 ITEM-06 tests；
- Policy/Effect/Tool/Session/Host/Rust、其他 Item 文档、共享 exports；
- registry、bus、receipt port、persistence adapter、callback registry、Host adapter、public facade。

## 7. 验收

当前不能写出可直接运行的产品验收命令，因为目标 Port 的 canonical input types 尚不存在；伪造命令或空壳 test 不能关闭 blocker。blocker 关闭后，本 WO 至少应冻结并验证：

1. repository create/CAS/get/list 只接受 canonical V1 DTO；stale CAS 与跨 owner/ref 输入不能变成 last-write-wins；
2. handler invoke 只接受 frozen snapshot + canonical event + optional `AbortSignal`，返回 runtime `unknown` candidate，不伪装为 `HookOutcomeV1`；
3. 后继 HookBus validation owner 明确：candidate 派生 HookReceipt terminal outcome / chain decision commit 前复用 `classifyHookOutcomeV1`；invalid=`HOOK_OUTPUT_INVALID`，target/new-work dispatch=0，rewrite/annotation apply=0；既有 handler-side Effect/receipt/unknown/reconciliation 保留且不回滚、不覆盖、不伪称未执行；
4. type/AST 负向检查证明两个 Port 不含 raw callback、attachment lease、Host handle、executable command/network/model 或 adapter import；
5. contract double 与真实 consumer 可用同一签名，Mock 不声称持久化、Host 或 crash-recovery 保证；
6. focused test、相关 typecheck、architecture verify、docs check 与 diff check 有可直接运行命令。

本次设计自检命令：

```bash
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
git diff --check -- docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-002.md
```

## 8. 失败与恢复

- 任一 blocker 未关闭时，任何 Port 产品代码、测试空壳、adapter、fake 或 export 写入都属于越界；保持 `incomplete / blocked`。
- producer 类型、capability integration 或 source owner 发生冲突时停止，不用 generic、duplicate DTO、compat shim 或默认权限语义绕过。
- 本次 correction 只修改本 WO，可按 scoped 单文件 diff 回退；不修改 ITEM-15 核心文档、accepted Domain、CTR-06-006、roadmap 或共享状态。

## 9. 开工顺序

1. foreign ITEM-08 + ITEM-04 design amendment 先关闭 `BLOCK-ITEM-15-016-03` 的 lifecycle canonical source topology：production writers、authoritative durable fact、bounded immutable intent retention、commit/recovery/response-loss 与 idempotent append identity 均明确。
2. `CTR-ITEM-15-011` / `ACT-ITEM-15-007` 只做 docs-only exact source→Hook mapping；此步不要求 15-007 implementation accepted。
3. `ACT-ITEM-15-016` 此后才创建一份 JIT WO，在 `event-envelope-aggregate.ts` 实现并达到 accepted exit。
4. ITEM-15 / 架构 owner 关闭 `BLOCK-ITEM-15-002-02`；只有选择进入 permission snapshot preimage 时才请求 ITEM-12 amendment。
5. `ACT-ITEM-15-017` 再完成 snapshot aggregate 设计、JIT WO、实现与 accepted exit。
6. 维护者在本页冻结 exact imports/signatures、代表性 cases 与可执行 focused command，并做 scoped review。
7. 只有页首同时为 `ready / ready` 时才允许实现两个 Port 与 focused test。

Definition of Done：`BLOCK-ITEM-15-016-03` 的 foreign topology 与 15-007 docs-only mapping 已关闭，`ACT-ITEM-15-016` 和 `ACT-ITEM-15-017` 均有 accepted current source，capability ceiling/求交决策已关闭；本页补齐 exact imports、完整签名、CTR-007 与扩展错误的分源表、版本/Mock/消费者表、focused direct command 与正向/负向/边界/并发/失败验收；fresh scoped review Blocker/P1=`0/0`；页首才可改为 `ready / ready`。当前不满足。
