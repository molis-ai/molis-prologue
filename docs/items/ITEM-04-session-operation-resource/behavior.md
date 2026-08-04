# ITEM-04 Session Operation Resource Behavior

Behavior version：`1.0.0-rc.1`。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-04-001 | Happy path | encrypted Session、typed Operation、Attempt、大结果 | terminal snapshots、resource lineage、canonical event sequence 原子可关联；正文只在 resource |
| BEH-ITEM-04-002 | Validation / deny | 非 owner、archived Session update、非法 transition | stable safe not-found/archived/transition；不泄漏跨 owner existence |
| BEH-ITEM-04-003 | Cancel / timeout | prepared/running/receiving cancel | prepared→cancelled 且零 dispatch；dispatch 后 abort 并依 receipt→cancelled 或 reconcile |
| BEH-ITEM-04-004 | Idempotency | 重复 prepare/start/query 或同 key 异 fingerprint | 同输入 join/replay；异 input conflict；不多建 Operation/Attempt |
| BEH-ITEM-04-005 | Crash / recovery | Operation/Attempt/Event 每个 persistence fence 崩溃 | pre-dispatch resumable；post-dispatch no receipt→unknown/reconcile；terminal immutable/replay |
| BEH-ITEM-04-006 | Resource crash | 部分 chunks、manifest commit、key destroy、cleanup 各点崩溃 | unpublished chunks orphan；published whole；destroy 后不可读；cleanup idempotent |
| BEH-ITEM-04-007 | Concurrency | 同 Session 并行不同 Operation | Operation/Attempt 独立；session mutation CAS；event stream 各自 sequence 连续 |
| BEH-ITEM-04-008 | Retry | terminal failed/cancelled 显式 retry | 旧 Operation 不 reopen；新 prepared Operation 带 `retryOf`，首次 Attempt 后创建 |
| BEH-ITEM-04-009 | Event/backpressure | slow subscriber 超 256 events/1MiB | subscriber 得 overflow + last cursor；journal/producer 不丢 event、不无界增长；重连恢复 |
| BEH-ITEM-04-010 | Purge | key destroyed、cipher deletion failed | read 永久失败；receipt cleanup pending；重试只 cleanup，不重建 key |
| BEH-ITEM-04-011 | Redaction | title/event/resource metadata 含正文/secret | public list/event/error 只 allowlist metadata/ref；unsafe event append 被拒绝 |
| BEH-ITEM-04-012 | Mock parity | Memory repositories 运行同 crash/CAS/event suite | state/error/sequence 对等；只有真实 Host 证明 encryption/durability |
| BEH-ITEM-04-013 | Event single owner | ITEM-03/05/08/10 emit，ITEM-24 project | producers 经同 `CanonicalEventJournal.append`；ITEM-24 read-only，projection 重建不改 journal |
| BEH-ITEM-04-014 | Migration/AppData boundary | ITEM-27/30 保存/迁移 product refs | ref/lineage 可保存；产品 entity/index/migration mapping 不写入 Session/Resource domain |
| BEH-ITEM-04-015 | Nexus-shaped Session directory core（P0） | stable list/get safe summary、active↔archived restore CAS、purge preview 后并发变化/expiry | directory 只含 bounded safe summary/count/ref；archive 可逆且版本单调；stale preview 拒绝；purge key-first；tags/favorite filter 未安装时显式 unsupported |
| BEH-ITEM-04-016 | Read-only Session replay | exact Session/cursor restore，含 complete/partial/gap/restart | 同 journal 得同 projection digest；partial 不猜缺项；Provider/Tool/mutation count 全为 0 |
| BEH-ITEM-04-017 | ResultResource native lifecycle | create/get/list/range/regenerate、staging crash、orphan GC | regenerate 必须绑定 distinct new Attempt fence + source-first lineage + CAS；public 只见完整新 manifest；旧结果不覆盖；orphan 按 fence 清理 |
| BEH-ITEM-04-018 | Status/recovery + UI boundary | Runtime/Session status 含 running、reconcile、cleanup 与 evidence/capability 缺口；App 构建 draft/split/status bar | snapshot bounded/deterministic；缺 evidence 为 degraded；无自动 recovery；DLG view state 只由 ITEM-27 typed AppData/view profile + SDK snapshots 组合 |
| BEH-ITEM-04-019 | Session metadata extension（P1） | title/tags/favorite create/update/filter、same-key replay、concurrent revision change | metadata normalize + 同 revision 原子更新；directory filter cursor 绑定 owner/query/sort/revision；stale update conflict；不写 App view state |
| BEH-ITEM-04-020 | Sync staging import（P2） | ITEM-26 pull staging valid/owner mismatch/digest corrupt/base conflict/crash after local append | 只有 verified projection 经 ITEM-04 use-case 写入；invalid/conflict 零 journal write；append receipt 决定 old/new，unknown 只对账不重复 import；offline local history/replay 始终可用且 Sync network=0 |
| BEH-ITEM-04-021 | Host large-file intake（P0） | 8–30 opaque files；128MiB成功、per-item/total 512MiB边界、source replacement/grant revoke/MIME drift、cancel与每个chunk/manifest fence崩溃 | native Host逐chunk直写不可见staging，JS heap/IPC无file bytes/path；任一项失败整批public count=0；成功原子发布全部exact resources；取消/partial只留fenced orphan；unknown不自动重读；Pocket Museum original→preview lineage可复验 |

## 实现期 failure 与 handoff 行为

- 每个 Action 未有 validation receipt 即未提交；partial data outcome 只看 durable revision/sequence/fence/manifest/purge receipt。
- canonical journal append、terminal Operation、published resource、destroyed key 不回滚；用 linked retry、new resource revision、cleanup 或 reconciliation。
- 任何 terminal reopen、sequence 重写、payload 正文、第二 event owner 或 ITEM-24 write request 都触发 contract review 并停止。
- Handoff 必须含 exhaustive transition oracle、every-fence report、event gap/overflow/cursor report、resource integrity/purge/regeneration-Attempt report、status/recovery snapshot、Rust/Memory parity、architecture owner proof 和 unresolved=`[]`；缺一项 reviewer 拒绝。
