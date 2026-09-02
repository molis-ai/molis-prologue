# 05 · 链路E：Storage / Persistence / Recovery

| 字段 | 内容 |
|---|---|
| 复验日期 | 2026-08-22 |
| 对象 | `packages/sdk/src/storage/*`（kernel）、`crates/prologue-storage/*`（durable）、恢复链（recovery-classifier/status、mutation recovery inspection） |
| 结论 | kernel 不变量齐全且两侧对齐，Rust 测试全绿；核心缺口是 **SDK 内 resource txn / content authority 只有内存实现**（F-16），以及治理链的 lockfile 冻结漂移（F-13，与 wyj-verify 登记的阻塞同源） |

## 1. 存储分层事实

```text
Application services
→ Session/Operation ports 内嵌的 repository 实现（port+adapter 合一）
→ storage/* kernel（内存态 + 不变量强制）
→ Host bridge（42 命令中的 atomic/journal/lease/schema/secure 五族）
→ prologue-storage sqlite（WAL + synchronous=FULL，owner_digest 首键）
```

- TS kernel：atomic-store.ts（CAS expectedRevision + tombstone）、journal-store.ts（物理偏移单调）、lease-store.ts（bigint fence）、schema-migration.ts、resource-reference-txn.ts、resource-content-authority.ts。
- Rust durable：sqlite.rs 单点 DDL（27 张表），lease.rs / journal.rs / atomic.rs / model_network_dispatch.rs / secure_content.rs。

## 2. 抽查通过的关键不变量

| 不变量 | 证据 |
|---|---|
| 追加顺序 = 物理偏移 | journal-store.ts：append 强制 `expectedPhysicalOffset === nextPhysicalOffset` 否则 `SEQUENCE_CONFLICT`；幂等 identity 重放校验 bytesDigest；单线程 runGate 串行化 |
| 租约 fence 单调 | TS lease-store.ts 全 bigint fence；Rust lease.rs `fence: u64` + `expires_at_monotonic_ms` + clock_fingerprint 三重防时钟回拨 |
| CAS 冲突显式化 | atomic commit receipt 校验 expectedRevision；domain 层再验一次（session.ts:618-620） |
| 密钥不落明文 | secure_use_token 消费在 Rust 侧 `consume_use_token_in`（purpose=`provider_auth`），token 一次性、TTL 固定 |
| dispatch 记账幂等 | model_network_dispatch claim（不存在 INSERT claimed / fingerprint 不符 IdempotencyConflict / 相符幂等返回）；promote 先烧 token 再 CAS |

## 3. 恢复链路

- 操作级：markAttemptUnknown → reconciliation_required → reconcileAttempt(evidenceDigest) 收敛（transitions.ts:1024-1094）。
- 网络级：dispatch 半途崩溃停在 claimed/dispatching_ambiguous（无终态），`inspect_dispatch` + JS network-host-inspect 的 unknown/HOST_RESTARTED/DISPATCH_STATE_AMBIGUOUS 分类做对账。
- 聚合视图：recovery-classifier 决策树 fail-closed（coverage 不全/能力缺失/gap 一律 reconciliation_required），recovery-status 按 degraded>attention>running>idle 投影。
- mutation recovery inspection：复用原命令加 `mode:"inspect"` 读保留事实（Rust lib.rs handle_atomic_inspect 等），TS 侧以 Symbol 键挂在 host 上防止误用为常规路径。

## 4. 发现的问题

| ID | 级别 | 发现 | 证据 |
|---|---|---|---|
| F-16 | P2 | resource-reference-txn 与 resource-content-authority 在 SDK 内**只有内存实现**（createResourceReferenceTxn 直接转发 memory 版）；生产持久性依赖宿主侧另建 durable 版本。当前 Tauri host 未暴露对应命令——跨重启后这两类事实（use 引用门、内容权威销毁证明）无法从 SDK 侧恢复 | storage/resource-reference-txn.ts:687→430；storage/resource-content-authority.ts:395 |
| F-15 | P2 | （承接链路B）purge 后关联行不清、orphan staging 依赖 GC 运行；GC 不运行则密文滞留 | 见 [02-session-lifecycle.md](./02-session-lifecycle.md) §5 |
| F-13 | P1 | 治理锚漂移：bootstrap V5 门禁 7 个用例确定性失败，根因是 WO-ITEM-01-001 冻结的 pnpm-lock.yaml digest（a2922f…）与仓库实际（96d437…）不一致——与 docs/wyj-verify 已登记的人工阻塞同源，ox-check 独立复现确认仍未修复 | test/governance/bootstrap.test.ts V5-POS-001 断言输出 |
| F-19 | P2 | 治理构建链漂移：package-integrity PI2-GZIP/PI2-LIFE 边界 mutant 断言失败、reproducible-build RC2-03 `PROVENANCE_INCOMPLETE`、entrypoint-generation CASE-003 内部 15s 死线在本机超时（文件总耗时 30s）。三者共同指向「治理脚本期望与当前树状态脱节」，需要一次性重新冻结基线 | test/governance/{package-integrity,reproducible-build,entrypoint-generation}.test.ts |
| F-20 | P2 | **空测试文件进主干**：test/item-03/model-input-declaration.test.ts 是纯类型声明文件（177 行 const 断言，零 describe/it），vitest 4 判 "No test suite found" 直接失败。类型测试不应占用 `.test.ts` glob | 该文件全文 |
| F-21 | P3 | RC2-01（导入 build-sdk-rc/release-staging 并跑 argv 矩阵）内部死线 5s，本机串行也超——同 CASE-003 属机器速度敏感的死线设置 | reproducible-build.test.ts:715 起 |

## 5. 测试覆盖

- TS：item-02 atomic/journal/lease/resource-txn/content-authority/schema-migration contract 测试 + memory-host honesty/fault-host oracle；item-04 恢复矩阵（S12-S24 场景：restart fence、store response loss、destroy-unknown、owner isolation）。
- RS：prologue-storage 6 个 conformance 测试全绿（cargo test --workspace 43 通过 0 失败，2026-08-22 实测）。
