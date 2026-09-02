# 02 · 链路B：Session / Operation / ResultResource 生命周期

| 字段 | 内容 |
|---|---|
| 复验日期 | 2026-08-22 |
| 对象 | `packages/sdk/src/session/**`、`storage/{atomic-store,journal-store,lease-store,resource-*}` |
| 结论 | 状态机纯函数化、并发保护多层（CAS+lease+fence）、事件帧有界——主链路质量高；但存在 **SessionService 无租约**、**purge 不清理关联行**、**resource txn/authority 只有内存实现** 三个真实缺口 |

## 1. Session 状态机（domain 纯函数）

```text
active ⇄ archived → purging → purged
                      │
                      └─ encrypted 必须持 key 销毁证明（proof.revision == keyScopeRef.revision+1）
                         否则 PURGE_UNCERTAIN
```

- 定义与转换：[session/domain/session.ts:590](../../packages/sdk/src/session/domain/session.ts#L590) `transitionSessionCore`；状态闭集 session-state.ts。
- 快照投影：purged 一律 SESSION_NOT_FOUND（session.ts:675），不泄漏已删会话。

## 2. 三服务职责边界

| 服务 | 职责 | 并发保护 |
|---|---|---|
| SessionService | SessionCoreRecord 状态机 + 命令两阶段提交（prepared→dispatched→recorded→committed→completed）+ key scope 生命周期 | 进程内全局单队列；存储层 CAS；**无跨进程 lease**（见 F-14） |
| OperationService | operation aggregate 全周期命令 + attempt 管理 + 幂等重放（commandFacts 单调追加日志） | per-operationId 尾队列 + LeaseStorePort 30s TTL 租约 + fence token 写入 CAS |
| ResourceService | ResultResource staging→publish 流水线（逐 chunk digest 校验）、bindForUse 发 use guard digest | retentionRevision CAS + GC lease（30s） |

三者互不直接 import，只通过 ports 组合（OperationService 可选注入 ResourceReferenceTxnPort 等）。Application 层零 I/O、零 Date/clock 直取（全图 grep 通过）；时钟一律 port 注入 + `assertClockContinuity` 断言。

## 3. 大正文隔离

- 事件帧上限 16,384 字节（domain/event.ts:76 MAX_FRAME_BYTES），深度/节点数受限；journal 侧再验并比对 JSON 相等。
- Operation settle 的 eventIntent 只带 refs/digests 摘要（commandPayloadDigest），正文本体只在 resource store chunks + manifest digest。符合「大正文走 ResultResource、事件只带有界摘要」的架构要求。

## 4. 引用/保留/清理链路

```text
consumeAndPublish(staging→publish)
→ bindForUse(per-resource useGuardDigest + batch batchGuardDigest)
→ mark-dispatched: commitDispatchedWithUse(原子开 use 行 + 提交 aggregate，内存事务快照回滚)
→ settle: closeAttemptUses
→ purge: preparePublishedPurge(open use → RESOURCE_IN_USE，否则关 gate)
         → destroyContentAuthority(key 销毁证明) → recordDestruction → cleanupCiphertext
→ runGc: scope lease → listGcCandidates(cleanup-pending / expired-published / releasable-orphan) → 逐个续租处理
```

引用安全做得扎实：删除前检查 open uses、use binding 校验 manifest/session/expiry、until 过期拒绝新 use、purging/purged 会话拒绝新绑定、孤儿 staging 有 releasable-orphan 回收分支。

## 5. 发现的问题

| ID | 级别 | 发现 | 证据 |
|---|---|---|---|
| F-14 | P2 | **SessionService 无跨进程租约**：OperationService 有 lease+fence，SessionService 只靠 atomic store 行级 CAS + command stage 幂等收敛。正确性可收敛（冲突以 REVISION_CONFLICT/IDEMPOTENCY_CONFLICT 浮出）但失败面更宽，两个 runtime 同时操作同一 session 时体验不对称 | [session-service.ts](../../packages/sdk/src/session/application/session-service.ts) 全文无 lease；operation-repository.ts:1527-1666 对照 |
| F-15 | P2 | **purge 不清理关联数据**：finish-purge 后 operation aggregates、event journal streams、resource rows 都留在 store（atomic store 支持 tombstone 但 session 链无调用方提交 null）。资源靠 retention/GC 兜底回收；若 host 从不运行 GC，cleanup-pending 密文与 orphan staging 永久滞留 | session-service.ts purge 路径；`ResultResourceSessionPurgePort.inspectImpact/purgeBatch` 在 src 内零调用方（ports/resource-retention.ts:301 定义，仅测试使用） |
| F-16 | P2 | **resource reference txn 与 content authority 只有内存实现**：`createResourceReferenceTxn` 只是转发内存版（resource-reference-txn.ts:687→430）；`resource-content-authority.ts` 仅 memory 版。生产持久性依赖宿主侧另建 durable 实现，SDK 当前无法保证这两类事实跨重启 | storage/resource-reference-txn.ts、storage/resource-content-authority.ts |
| — | P2 | ports 目录内嵌完整持久化实现（`createAtomicSessionRepository`、`createOperationRepository`、`createEventJournalStore` 都是 port+adapter 合一），「ports」名不符实；Tauri 代码虽被正确隔离在 src/host/tauri/*，但层次命名与 architecture 文档的 Port=最窄合同表述有偏差 | session/ports/*.ts |
| — | P3 | SessionService 全局单队列串行所有 session 的所有命令——吞吐瓶颈而非正确性问题；高并发场景下所有会话互相排队 | [session-service.ts:918-927](../../packages/sdk/src/session/application/session-service.ts#L918-L927) |
| — | P3 | PURGE_UNCERTAIN（destroy-outcome-unknown）只能经 inspectRecovery 显式 reconcile，无自动重试器；崩溃后是否恢复取决于消费者接线 | session-service.ts:1443 起 |

## 6. 恢复分类

`recovery-classifier.ts` 决策树：coverage 不全/能力缺失/manifest 漂移/op reconciliation_required/attempt unknown/outcome-unknown/event gap → `reconciliation_required`；terminal 本地齐备（digest 匹配）→ `terminal_local`；live 且未派发 → `resumable`。聚合视图 `recovery-status.ts` 按 degraded > attention_required > running > idle 投影，窗口 digest 自校验。分类规则完整、fail-closed 方向一致。

## 7. 测试覆盖

test/item-04/ 下 40+ 文件覆盖 session/operation/event/recovery/resource 全部主路径与故障路径（CAS 冲突、store response loss、restart fence、destroy-unknown、owner isolation、negative-zero effects 等）；存储 kernel 合同测试在 test/item-02/。
