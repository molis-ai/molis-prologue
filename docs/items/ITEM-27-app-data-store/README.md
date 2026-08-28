# ITEM-27-app-data-store

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-27-001](./work-orders/WO-ITEM-27-001.md) | `ready` | `done` |
| 1A | [WO-ITEM-27-001-A](./work-orders/WO-ITEM-27-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-27-001-B](./work-orders/WO-ITEM-27-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-27-001-C](./work-orders/WO-ITEM-27-001-C.md) | `ready` | `done` |
| 1D | [WO-ITEM-27-001-D](./work-orders/WO-ITEM-27-001-D.md) | `ready` | `done` |
| 2 | [WO-ITEM-27-002](./work-orders/WO-ITEM-27-002.md) | `ready` | `done` |
| 2B | [WO-ITEM-27-002-B](./work-orders/WO-ITEM-27-002-B.md) | `ready` | `done` |
| 2C | [WO-ITEM-27-002-C](./work-orders/WO-ITEM-27-002-C.md) | `ready` | `done` |
| 3 | [WO-ITEM-27-003](./work-orders/WO-ITEM-27-003.md) | `ready` | `done` |
| 3A | [WO-ITEM-27-003-A](./work-orders/WO-ITEM-27-003-A.md) | `ready` | `done` |
| 4 | [WO-ITEM-27-004](./work-orders/WO-ITEM-27-004.md) | `ready` | `done` |
| 4A | [WO-ITEM-27-004-A](./work-orders/WO-ITEM-27-004-A.md) | `ready` | `done` |
| 4B | [WO-ITEM-27-004-B](./work-orders/WO-ITEM-27-004-B.md) | `ready` | `done` |
| 5 | [WO-ITEM-27-005](./work-orders/WO-ITEM-27-005.md) | `ready` | `done` |
| 5A | [WO-ITEM-27-005-A](./work-orders/WO-ITEM-27-005-A.md) | `ready` | `done` |
| 5B | [WO-ITEM-27-005-B](./work-orders/WO-ITEM-27-005-B.md) | `ready` | `done` |
| 6 | [WO-ITEM-27-006](./work-orders/WO-ITEM-27-006.md) | `ready` | `done` |
| 6B | [WO-ITEM-27-006-B](./work-orders/WO-ITEM-27-006-B.md) | `ready` | `done` |
| 6C | [WO-ITEM-27-006-C](./work-orders/WO-ITEM-27-006-C.md) | `ready` | `done` |
| 6D | [WO-ITEM-27-006-D](./work-orders/WO-ITEM-27-006-D.md) | `ready` | `done` |
| 6E | [WO-ITEM-27-006-E](./work-orders/WO-ITEM-27-006-E.md) | `ready` | `done` |
| 6F | [WO-ITEM-27-006-F](./work-orders/WO-ITEM-27-006-F.md) | `ready` | `done` |
| 6G | [WO-ITEM-27-006-G](./work-orders/WO-ITEM-27-006-G.md) | `ready` | `done` |
| 7 | [WO-ITEM-27-007](./work-orders/WO-ITEM-27-007.md) | `ready` | `done` |
| 7B | [WO-ITEM-27-007-B](./work-orders/WO-ITEM-27-007-B.md) | `ready` | `done` |
| 7C | [WO-ITEM-27-007-C](./work-orders/WO-ITEM-27-007-C.md) | `ready` | `done` |
| 7D | [WO-ITEM-27-007-D](./work-orders/WO-ITEM-27-007-D.md) | `ready` | `done` |
| 8 | [WO-ITEM-27-008](./work-orders/WO-ITEM-27-008.md) | `incomplete` | `blocked` |
| 8A | [WO-ITEM-27-008-A](./work-orders/WO-ITEM-27-008-A.md) | `ready` | `done` |
| 9 | [WO-ITEM-27-009](./work-orders/WO-ITEM-27-009.md) | `incomplete` | `blocked` |
| 9A | [WO-ITEM-27-009-A](./work-orders/WO-ITEM-27-009-A.md) | `ready` | `done` |
| 9B | [WO-ITEM-27-009-B](./work-orders/WO-ITEM-27-009-B.md) | `ready` | `done` |
| 9C | [WO-ITEM-27-009-C](./work-orders/WO-ITEM-27-009-C.md) | `ready` | `done` |
| 9D | [WO-ITEM-27-009-D](./work-orders/WO-ITEM-27-009-D.md) | `ready` | `done` |
| 10 | [WO-ITEM-27-010](./work-orders/WO-ITEM-27-010.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-27-011](./work-orders/WO-ITEM-27-011.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-27-012](./work-orders/WO-ITEM-27-012.md) | `ready` | `done` |
| 13 | [WO-ITEM-27-013](./work-orders/WO-ITEM-27-013.md) | `ready` | `ready` |
| 13A | [WO-ITEM-27-013-A](./work-orders/WO-ITEM-27-013-A.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-27-001` 已 `done / accepted`：纯 Domain collection/record/command/transition、独立 kernel hex oracle、focused 99/99。fresh review Blocker/P1=`0/0`。不激活 `runtime.appData`。

`WO-ITEM-27-001-A` 已 `ready / done / accepted`：纯 Domain `classifyAppDataClassV1`（`metadata|secure_content|mixed`）。focused 8/8，001 Domain 回归 99/99，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-27-033`。不得把 008 / 009 整页标 ready。

`WO-ITEM-27-001-B` 已 `ready / done / accepted`：纯 Domain `classifyAppDataQuarantinePolicyV1`（`allow_healthy_records|fail_collection`）。focused 7/7，001-A 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-27-034`。不得把 008 / 009 整页标 ready。

`WO-ITEM-27-001-C` 已 `ready / done / accepted`：纯 Domain `classifyAppDataRecordStateV1`（`live|tombstone|quarantined`）。focused 8/8，001-B 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-27-035`。不得把 008 / 009 整页标 ready。

`WO-ITEM-27-001-D` 已 `ready / done / accepted`：纯 Domain `classifyAppDataCollectionStateV1`（9 字面）。focused 15/15，001-C 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-27-036`。不得把 008 / 009 整页标 ready。27 leftover 高价值闭集（class / quarantine / record state / collection state）已抽完；不再切 12 intent 转移表。

`WO-ITEM-27-002` 已 `done / accepted`：collection registry application / Admin boundary。raw schema 编译 → Domain definition → Admin persist → process-local attachment 派生 `registered|ready`。focused 23/23、Domain 回归 99/99。不发明 Host resource authority；不实现 delete、record CRUD、event、public facade 或 conformance factory。

`WO-ITEM-27-003` 已 `ready / done / accepted`：typed create/get/list/update/delete CAS。focused 23/23，Domain 99/99，registry 23/23，tsc 0。review Blocker/P1=`0/0`。generic Atomic kind `app-data-record`；tombstone 是 live value。不发明 Host capability。

`WO-ITEM-27-003-A` 已 `done/accepted`：003 写路径 / list 改走 `getLive`。focused 8/8，003/006-F/002-C 回归 38/38。review Blocker/P1=`0/0`。bump 后 stale create 建 live-v2 行；旧行 update/delete → `APP_DATA_MIGRATION_REQUIRED`。不改 FX-009，不把 008/009 标 ready。

`WO-ITEM-27-009-B` 已 `done/accepted`：source-internal module 增加可枚举第六键 `migration`。focused 6/6，002-C/006-E/006-F 回归 26/26。review Blocker/P1=`0/0`。009-A 竖切仍过；bump 后经 `module.migration.migrateRecord` 可迁。不写 public/008，不把 009 整页标 ready。

`WO-ITEM-27-006-G` 已 `done/accepted`：isolate / repair / scan 改走 `getLive`。focused 7/7，006/014/006-F 回归 28/28。review Blocker/P1=`0/0`。bump 后 older isolate 为 `MIGRATION_REQUIRED` 不是 `NOT_FOUND`。不把 008/009 标 ready。

`WO-ITEM-27-007-D` 已 `done/accepted`：007 export/import/purge 改走 `getLive`。focused 6/6，007-A/B/C 回归 24/24。review Blocker/P1=`0/0`。import 把 live collectionRef 交给 005。不把 008/009 标 ready。

`WO-ITEM-27-005-B` 已 `done/accepted`：005 `commit` 改走 `getLive`。focused 7/7，005/005-A 回归 20/20。review Blocker/P1=`0/0`。bump 后 stale create 建 live-v2 行；旧行 update/delete → `APP_DATA_MIGRATION_REQUIRED`。不把 008/009 标 ready。

`WO-ITEM-27-004-B` 已 `done/accepted`：004 create/replace/purge 改走 `getLive`。focused 7/7，004/004-A 回归 15/15。review Blocker/P1=`0/0`。bump 后 stale create 建 live-v2 secure 行；旧行 replace/purge → `APP_DATA_MIGRATION_REQUIRED`，`beginStage=0`。不把 008/009 标 ready。

`WO-ITEM-27-009-C` 已 `done/accepted`：module 可选装配 004 secure commit。focused 6/6，009-A/B 回归 6/6。review Blocker/P1=`0/0`。缺 port 仍六键；注入后七键，bump 后 `module.secure.create` 建 live-v2 行。不把 008/009 整页标 ready。

AppData application 写路径 `getLive` 扫尾已完成（003/004/005/006/007）。下一主链是 008 Host adapter；当前 Host manifest 没有 `app-data@1`，`storage.atomic@1` 只有单行 commit，005 的 `commitAtomic` 仍是 Memory-only，004 依赖的 SecureContent stage/inspect/publish 也没有真实 Host command。12-005 只剩 OS isolation / same-command+touch / capability digest 预像等外国门；它是否适用于 Host 私有数据库写入仍须由 ITEM-12/02 明确，ITEM-27 不得自造 lease 或 PolicyReceipt。008 保持 `incomplete/blocked`，不得把 008/009 标 ready。

`WO-ITEM-27-004` 已 `done/accepted`：unpublished `beginStage` + header CAS + `publish`。focused 8/8，Domain/registry/003 回归 145/145。review Blocker/P1=`0/0`。不建 Operation、不写 ResultResource。

`WO-ITEM-27-004-A` 已 `done/accepted`：004 可选接入 006-B 同一 fence。focused 7/7，004/006-D 回归 11/11。review Blocker/P1=`0/0`。未注入时 004 行为不变。

`WO-ITEM-27-005` 已 `done/accepted`：metadata-only bounded atomic batch。focused 13/13，001–004 回归 153/153。review Blocker/P1=`0/0`。缺 capability → `APP_DATA_BATCH_UNSUPPORTED`。不发明 `AppDataCommitPort`，不对 batch header 逐条 `store.commit`。

`WO-ITEM-27-005-A` 已 `done/accepted`：005 `commit` 可选接入 006-B 同一 fence。focused 7/7，005/006-B 回归 26/26。review Blocker/P1=`0/0`。

`WO-ITEM-27-006` 已 `done/accepted`：compatibility scan + 同版本 corrupt isolate。focused 13/13，001–005 回归 166/166。review Blocker/P1=`0/0`。不跑 v1→v2→v3，不建 Operation。

`WO-ITEM-27-006-B` 已 `done/accepted`：application fence 落盘 + 003 可选 enforce。focused 13/13，006/003 回归 36/36。review Blocker/P1=`0/0`。无 Operation，不改 002 collection durable。

`WO-ITEM-27-006-C` 已 `done/accepted`：quarantined → live repair。focused 8/8，006/003 回归 36/36。review Blocker/P1=`0/0`。

`WO-ITEM-27-006-D` 已 `done/accepted`：scan/applyFence 接受全部 ready dataClass；isolate 仍只 metadata。focused 3/3，006/006-B 回归 26/26。review Blocker/P1=`0/0`。解锁后继 004 fence。

`WO-ITEM-27-006-E` 已 `done/accepted`：单步 metadata `migrateRecord`。collection 已在目标 version；record 恰好落后一档；process-local function migrator；校验当前 metadata schema。focused 11/11，006/003/001 回归 135/135。review Blocker/P1=`0/0`。不跑 FX-003，不加 Operation，不改 002，不把 008/009 标 ready。

`WO-ITEM-27-006-F` 已 `done/accepted`：`getLive` 按 collection id 取 live snapshot；`migrateRecord` 改走 `getLive`。focused 7/7，002-C/006-E/002 回归 42/42。review Blocker/P1=`0/0`。002-C bump 后旧行可单步迁移。不改 `get` exact-ref。不把 008/009 标 ready。

`WO-ITEM-27-007` 已 `done/accepted`（第一刀）：只读 export inventory。focused 8/8，006/003 回归 36/36。review Blocker/P1=`0/0`。不写 ResultResource，不 import/purge。

`WO-ITEM-27-007-B` 已 `done/accepted`（第二刀）：metadata-only Memory import，复用 005 atomic create。focused 8/8，007/005 回归 21/21。review Blocker/P1=`0/0`。不写 ResultResource，不 purge，不建 Operation。

`WO-ITEM-27-007-C` 已 `done/accepted`（第三刀）：metadata header 物理删除（`store.commit(null)`）。focused 8/8，007-A/B+003 回归 39/39。review Blocker/P1=`0/0`。不改 collection Admin 终态，不毁 key，不建 Operation。

`WO-ITEM-27-002-B` 已 `done/accepted`：Memory reference truth 清点同一 store 的 record header，接 ITEM-06 `deny_while_referenced` Admin delete。focused 9/9，registry 23/23。review Blocker/P1=`0/0`。禁止 no-active factory；不写 Host/Rust；不得把 27-008 标 ready。

`WO-ITEM-27-002-C` 已 `done/accepted`：`update` 只允许 `recordSchemaVersion` 恰好 +1。v1→v3 的 FX-008 仍 fail closed。focused 8/8，002/006-E/003 回归 57/57。review Blocker/P1=`0/0`。不持久化 Domain `migration_*`。不把 008/009 标 ready。旧 record 003 get 可读；006-E 跨 stale collection revision 归后继。

`WO-ITEM-27-009-A` 已 `done/accepted`：source-internal application module，装配 002–007 已验收服务。focused 5/5，002/003 回归 46/46。review Blocker/P1=`0/0`。不写 public/composition，不装配 SecureContent，不把 009/008 标 ready。

`WO-ITEM-27-008-A` 已 `done/accepted`：Memory-only `AppDataCommitPort` 门面。focused 7/7，003/005/006 回归 49/49。review Blocker/P1=`0/0`。`hostAdapter==="unavailable"`。不把 008/009 整页标 ready。

`WO-ITEM-27-009-D` 已 `done/accepted`：module 可选装配 008-A Memory commit。focused 6/6，009-A/B/C 回归 12/12。review Blocker/P1=`0/0`。缺省六键不变；`memoryCommit:true` 后七键 `commit`，`hostAdapter==="unavailable"`。不把 008/009 整页标 ready。2026-08-24 leftover remaining unique（009-A～D accepted）：**KEEP_BLOCKED** ITEM-01 `@prologue/sdk/app-data` + `runtime.appData` + public DTO + OperationHandle。wrapping 009-D / type-only Partial **过薄**。否决 `009-E`。009 整页仍 `incomplete/blocked`。

`WO-ITEM-27-012` 已 `ready / done`：AppData R-C module-core 收口。`core/{domain,application,ports,index.ts}` 成立；Admin/Memory/module 装配与 Function-public schema 校验服务归 adapters；Domain ExactRef 走 Kernel decoder/encoder，core 零 `kernel/admin`。item-27 两次 `32/378`，topology `4/4`，`ARCHITECTURE_VALID`。不激活 `@prologue/sdk/app-data`，不解冻 008/009，不进入 M2。

`WO-ITEM-27-013` 设计修订5现为 `ready / ready`：`WO-ITEM-27-012`与R-F Gate已accepted；Host `CTR-ITEM-02-030`/`WO-ITEM-02-015-B` Contract与production implementation均已accepted，fresh A级Host终审Blocker/P1/P2=`0/0/0`且writer已退出，foreign implementation blocker已关闭。ITEM-27已冻结M2 source-local surface、`definitionFingerprint` binding、metadata CRUD、secure create/replace、shared get/query/recovery与phase-aware错误映射。accepted `AppDataSecureRecordCommitServiceV1`仍是唯一stage→header→publish编排者；其factory/dependencies只追加缺省关闭的窄lifecycle observer。M2 source factory新增required `secureRecoveryInspection`：它是ITEM-02 `MutationRecoveryInspectionPort`仅含`inspectSecureStage|inspectSecurePublish`的exact frozen bound投影；root或projection missing/extra/inherited/accessor/explicit-undefined/malformed在tracker load/owner inspection/CAS/product mutation前同步`RUNTIME_OPTIONS_INVALID`。factory capture/bind后只用该companion做secure recovery inspection，`SecureContentHostPort.inspectStage`不得替代；Atomic inspection仍来自同一`RecoveryInspectableAtomicStore`。01-026只从accepted Host companion投影并注入，不成为producer/owner，也不能提供tracker persistence。tracker以独立Atomic kind持久化body-free `stage_call|header_call|publish_call|published` checkpoint，支持closed get/CAS/idempotency/conflict/restart load/owner-proof terminalize/显式prune，不写`app-data-record`或SecureContent body。publish已经committed但`after_publish` ACK丢失时，caller只传key；source必须重新读取tracker、current definition及captured companion/Atomic owner inspections，完整验证binding后才以current tracker ref作CAS fence写入带`terminalProofFingerprint`的`published`，全程SecureContent/header mutation replay=`0`。inspection/ref/citation只作定位，不能成为terminalize authority；冲突或证据不完整保持reconciliation，`publish_call`不可直接prune。只有closed `known_not_dispatched` readiness/capability proof且service/tracker/effect均0才ordinary unavailable；该proof刻意不含`HOST_TRANSPORT_UNAVAILABLE`。任一durable call-window ACK后，transport loss、timeout/raw unknown、before/after-commit response-loss都返回现有AppData reconciliation与最近ACK lookup，随后只inspect、不自动重放。stage与publish canonical tag不同，各owner receipt digest只验证各自input fingerprint；adoption只比较共同绑定的exact ref/revision、`definitionFingerprint`与header/Atomic relation，不比较跨tag digest相等。ITEM-02仍唯一拥有recovery companion methods、四个SecureContent recovery types、两个fingerprint helper与wire/capability/storage语义；ITEM-27逐字消费，不复制union、byte算法或command literal。batch、migration、portability、public package与global composition继续stable unavailable。

008 / 009 / 010 / 011 仍 blocked。`WO-ITEM-27-008` 已把下一步收窄为 foreign amendment：ITEM-02 先冻结单一 storage/SecureContent owner、真实 batch/recovery command topology 与 capability/ACL；ITEM-12 再明确内部 Host persistence 对 CTR-12-005 是 N/A 还是必须绑定同 command/touch。不得把 008-A Memory-only 门面冒充本 ACT。2026-08-24 leftover remaining unique：**KEEP_BLOCKED** ITEM-02 capability/command/ACL + batch/restart inspect + SecureContent stage + CTR-12-005 适用性。仿 04-011 fail-closed **不能冻**（`02-015` 不加 `app-data@1`）。不建 `008-B`。008 整页仍 `incomplete/blocked`。
