# ITEM-02 Runtime Host Storage Behavior

Behavior version：`1.0.0-rc.1`。

## Runtime 与 migration 状态

```text
Runtime:   starting → ready → stopping → stopped
              └───────────────┴──────→ failed
Migration: prepared → applied → verified
               └──────────→ failed_or_unknown (namespace unavailable)
```

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-02-001 | Happy path | compatible macOS Host、空 namespace 创建 Runtime | handshake、schema check/recovery 完成后 ready；startup 零 Provider/Tool/network calls |
| BEH-ITEM-02-002 | Validation / deny | app invalid、principal attestation invalid、protocol/capability 不足 | 打开领域 service 前 fail closed；failed Runtime 不可复用 |
| BEH-ITEM-02-003 | Isolation | 两 app/principal 使用相同业务 ID | namespace、AAD、cursor、lease、secure ref 均不可交叉读取/消费；跨 owner 与不存在同形 |
| BEH-ITEM-02-004 | Cancel / timeout | startup migration 或 shutdown 超时 | startup namespace 保持 unavailable/fenced；shutdown receipt 不伪报运行中 operation 终态 |
| BEH-ITEM-02-005 | Idempotency | 相同 key+fingerprint 重放 commit/secret write/destroy | 返回原 receipt；同 key 异 fingerprint 为 `IDEMPOTENCY_CONFLICT` |
| BEH-ITEM-02-006 | Crash / recovery | CAS commit 或 physical journal append 各 fence 崩溃 | 只见完整 old/new entry；不出现半 envelope/半 bytes；无法验证则 corrupt/fail closed |
| BEH-ITEM-02-007 | Key-first purge | key 销毁后、cipher cleanup 前崩溃 | ref 永久不可解密；重启只继续 cleanup，不重建 key；receipt 为 pending/complete |
| BEH-ITEM-02-008 | Concurrency | 两 writer 同 expectedRevision | 仅一个成功；失败方仅得安全 current revision，需新 command/key 显式重试 |
| BEH-ITEM-02-009 | Lease fencing | 新 holder 接管后旧 holder 迟到 | 所有带旧 fence 的 append/commit 被 `LEASE_LOST` 拒绝 |
| BEH-ITEM-02-010 | Corruption/migration | envelope/journal/migration receipt 损坏或 schema 较新 | namespace/object unavailable + safe causeRef；不猜测修复/降级 |
| BEH-ITEM-02-011 | Redaction | Host/Keychain/storage cause 含路径/secret | public error 只有 code、retry/recovery、relative/safe ref；raw cause 留 Host 受控 evidence |
| BEH-ITEM-02-012 | Mock parity | MemoryHost 未配置 secure/sandbox/durability | 与真实 Host 一样拒绝；manifest 不宣称 `kind=tauri` 或 Host-only 保证 |
| BEH-ITEM-02-013 | Event ownership | ITEM-04 append canonical event，ITEM-24 消费 projection | ITEM-02 只保存 opaque bytes/offset；无第二 sequence/cursor/backpressure/emitter API |
| BEH-ITEM-02-014 | AppData boundary | ITEM-27 用 AtomicStore/SecureContent 保存产品数据 | ITEM-27 拥有 typed collection/header/reference transaction；ITEM-02 无产品 collection/entity |
| BEH-ITEM-02-015 | Multi-process lease（P1） | 两个真实独立进程/窗口同时 acquire，holder 超时后 takeover，旧 holder 迟到 renew/commit | 任一时刻只有一个 current fence；旧 fence 的所有 mutation 为 `LEASE_LOST`；clock 不可信时双方均不得获权；单进程 primitive 测试不能代替该证据 |

## 实现期 failure 与 handoff 行为

- port/codec Action 在提交前失败不改变 Host/schema；adapter partial registration 使 Runtime 启动失败，不能暴露部分 capability。
- data mutation 的恢复只依据 durable receipt/fence/idempotency fingerprint；不得依据异常类型猜测是否提交。
- key destruction、已应用 forward migration 不可回滚；使用 cleanup/forward repair 或人工 reconcile，绝不重建 key/降 schema。
- 发现 contract/owner/capability/version 变化立即停止，输出 contract-review evidence；executor 不改 Contract 继续。
- handoff 缺任一 Rust/TS parity、crash fixture、secret scan、mock capability report 或 unresolved 非空时，reviewer 必须拒绝。
