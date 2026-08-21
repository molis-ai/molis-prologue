# ITEM-19 Memory 行为

## 状态约束

Memory 写操作复用 Operation/Attempt 状态机。条目 revision 单调增加；删除先写 tombstone，再执行可恢复 purge。query 与 injection 是只读 Operation，不改变长期 Memory。

`WO-ITEM-19-001-A` 已验收 Domain tags：最多 64 项、各 UTF-8 ≤128、无 NUL。content 16 KiB / scope / fingerprint 仍归 001 整页。

`WO-ITEM-19-001-B` 已验收 Domain `limit 1..200`。cursor / ranking / fingerprint 仍归 001 整页。

`WO-ITEM-19-001-C` 已验收 Domain query `strategy`：`keyword|full_text|vector|auto`。未知字面为 `MEMORY_INVALID_INPUT`。`auto` 在本刀只是字面，不计算 effectiveStrategy。ranking / cursor 仍归 001 整页。

`WO-ITEM-19-001-D` 已验收 Domain candidate `state`：`prepared|accepted|rejected|expired`。未知字面为 `MEMORY_INVALID_INPUT`。转移表 / persist 仍归 001 整页。

`WO-ITEM-19-001-E` 已验收 Domain entry `state`：`active|tombstoned|purge_pending|purged`。未知字面为 `MEMORY_INVALID_INPUT`。purge / 转移表仍归 001 整页。

`WO-ITEM-19-001-F` 已验收 Domain scope-delete `reason`：`owner-request|scope-retention|policy-expiry`。未知字面为 `MEMORY_INVALID_INPUT`。scope / purge 仍归 001 整页。

`WO-ITEM-19-001-G` 已验收 Domain relation `relationKind`：`evidence|source|derived-from|related`。未知字面为 `MEMORY_INVALID_INPUT`。relation state / Artifact status 仍归 001 整页 / ITEM-23。

`WO-ITEM-19-001-H` 已验收 Domain export `redactionProfile`：`standard|private`。未知字面为 `MEMORY_INVALID_INPUT`。export Host / digest 仍归 001 整页。

`WO-ITEM-19-001-I` 已验收 Domain export `includeContent`：`none|authorized`。未知字面为 `MEMORY_INVALID_INPUT`。export Host / digest 仍归 001 整页。

`WO-ITEM-19-001-J` 已验收 Domain `MemoryScope` 四变体 + ExactRef。未知 kind / 变体 × ref 错配 / extra-key / revision `0` / `-0` 为 `MEMORY_INVALID_INPUT`。owner 求交 / CAS / content 仍归 001 整页。不得把 001 / 10-002 / 08-004 标 ready。

合同纠偏（001-J 后、非 001-K，见 CTR-ITEM-19-022）：Memory content 收回自有闭集 `{ kind: "inline", text } | { kind: "resource", ref: ExactRef<"result-resource"> }`；inline UTF-8 `0..16384` 含端点、空串合法、NUL 非法。`inputFingerprint` 由 Memory 自有公式计算，不等 10-002，不含 permission snapshot hash。list cursor 复述 ITEM-06，Host AtomicStore token 原样往返；query cursor / `queryFingerprint` / ranking 归 ACT-004。001 整页仍 blocked，不得标 ready。

`WO-ITEM-19-001-INPUT` 已验收：同一 WO 内实现 content 闭集与 create/update `inputFingerprint`。不 persist。不实现 cursor codec。不得把 001 / 10-002 / 08-004 整页标 ready。不得冻 001-K。

`WO-ITEM-19-001-OWNER` 已验收：owner 求交 + CAS + persist-intent。不写 Host。不得冻 001-K。不得把 001 整页标 ready。

`WO-ITEM-19-003-A` 已验收：persist-intent 写入 AtomicStore。不 purge。不得把 003 整页标 ready。

`WO-ITEM-19-003-B` 已验收：按 exact ref 读回 persist-intent。revision 对不上发 `MEMORY_NOT_FOUND`，禁止 silent latest。不 purge。不得把 003 整页标 ready。

`WO-ITEM-19-003-C` 已验收：raw list 窗口 + Host cursor 原样往返。重放或篡改 cursor 发 `MEMORY_CURSOR_INVALID`。不 scope/states 过滤。不 purge。不得把 003 整页标 ready。

`WO-ITEM-19-001-DELETE` 已验收：单条 delete 装配 `tombstoned` persist-intent。不 purge。不写 Store。不得把 001 / 003 整页标 ready。

`WO-ITEM-19-001-SNAP` 已验收 MemorySnapshot 核心信封：闭集 `{ schemaVersion, ref, state, revision, scope }`。必须抽出 `{ state }` 调用 001-E。必须抽出 nested `scope` 调用 001-J。`schemaVersion` leftover 钉数字 `1`。`ref` leftover 钉 ExactRef `"memory"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`kind` / `artifactRefs` / `inputFingerprint` extra。001-E 合法 `{ state }` 对本刀非法。001-J 合法 `{ kind:"owner" }` 对本刀非法。缺 `scope` 不得退回 001-E。不解 persist / digest / Date。不发明 `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。不得把 001 整页标 ready。fixture `FX-ITEM-19-026`。

`WO-ITEM-19-001-REFS` 已验收 MemorySnapshot artifactRefs 信封：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs }`。必须抽出 SNAP 五键。`artifactRefs` leftover 钉 dense `0..128` ExactRef `"artifact"`。空数组合法。不发明 unique。`kind` extra。SNAP 合法五键对本刀非法。缺 `artifactRefs` 不得退回 SNAP。不解 persist / digest / Date / unique。不发明 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID`。不得冻 001-K。不得把 001 整页标 ready。fixture `FX-ITEM-19-027`。

`WO-ITEM-19-001-TIME` 已验收 MemorySnapshot createdAt 信封：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt }`。必须抽出 REFS 六键。`createdAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`kind` extra。REFS 合法六键对本刀非法。缺 `createdAt` 不得退回 REFS。不解 persist / digest / Date。不发明 `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。不得把 001 整页标 ready。fixture `FX-ITEM-19-028`。

`WO-ITEM-19-001-STAMP` 已验收 MemorySnapshot updatedAt 信封：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt }`。必须抽出 TIME 七键。`updatedAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`kind` extra。TIME 合法七键对本刀非法。缺 `updatedAt` 不得退回 TIME。不解 persist / digest / Date。不发明 `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。不得把 001 整页标 ready。fixture `FX-ITEM-19-029`。

`WO-ITEM-19-001-TAGS` 已验收 MemorySnapshot tags 信封：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags }`。必须抽出 STAMP 八键。必须抽出 nested `{ tags }` 调用 001-A。不解 unique。`kind` extra。STAMP 合法八键对本刀非法。缺 `tags` 不得退回 STAMP。不解 persist / digest / Date。不发明 `MEMORY_TAGS_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。不得把 001 整页标 ready。fixture `FX-ITEM-19-030`。

`WO-ITEM-19-001-BODY` 已验收 MemorySnapshot content 信封：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content }`。必须抽出 TAGS 九键。必须抽出 nested `content` 调用 INPUT `validateMemoryContentV1`。不解 digest。`kind` extra。TAGS 合法九键对本刀非法。缺 `content` 不得退回 TAGS。不解 persist / Date。不发明 `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。不得把 001 整页标 ready。fixture `FX-ITEM-19-031`。

`WO-ITEM-19-001-KEEP` 已验收 MemorySnapshot retention 信封：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention }`。必须抽出 BODY 十键。必须抽出 nested `retention` 走 `RetentionPolicy` 三变体。`kind` extra。不解 Date。不发明 days max。BODY 合法十键对本刀非法。缺 `retention` 不得退回 BODY。不解 persist / digest。不发明 `MEMORY_KEEP_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。不得把 001 整页标 ready。fixture `FX-ITEM-19-032`。

`WO-ITEM-19-003-D` 已验收：tombstone persist-intent 写入 AtomicStore。不 purge。不得把 003 整页标 ready。

### BEH-ITEM-19-001 — happy path

Given App 在自己的 owner 下创建 session scope Memory
When 使用 idempotencyKey 创建、query，并将结果 prepareInjection
Then 返回 exact revision，query 顺序稳定，ContextFragment 带来源 ref 与预算 receipt；删除后 get 返回 not found 或 tombstone 语义。

### BEH-ITEM-19-002 — validation / deny

Given 请求含跨 owner scope、未版本化 Character ref、超限正文或无权访问的 Artifact ref
When validator 与 policy 求值
Then 在写 journal 前返回 MEMORY_INVALID_INPUT 或 MEMORY_SCOPE_DENIED，副作用为零，并写一条脱敏 deny 审计。

### BEH-ITEM-19-003 — cancel / timeout

Given query 或 retention scan 正在执行
When caller 取消或达到 deadline
Then 停止后续检索/批次，返回 cancelled 或 MEMORY_QUERY_TIMEOUT；已提交的单条 CAS 不回滚，receipt 明确最后安全 cursor。

### BEH-ITEM-19-004 — idempotency

Given 相同 owner、命令类型和 idempotencyKey 的重复 create
When 输入指纹相同
Then 返回同一 snapshot/receipt；指纹不同则返回 IDEMPOTENCY_CONFLICT，不创建第二条记录。

### BEH-ITEM-19-005 — crash / recovery

Given 单条 delete、按当前 owner/scope preview+commit、retention expiry purge 或外部索引同步在 dispatched 后进程崩溃
When Runtime 重启扫描 journal
Then preview 固定的 exact refs/revisions/Policy 不重新扩展；已 tombstone 条目保持不可 query/inject，key-first purge 的最后安全 cursor/lease 可恢复。可证明未执行的 attempt 可安全终止或继续 frozen pending batch，可证明已提交的补发 receipt；无法证明的标为 MEMORY_RECONCILIATION_REQUIRED，绝不自动重放删除或外部写。Owner/scope delete 产生真实 tombstone/purge receipt，不以 hidden flag 冒充删除，retention worker 与 public delete 共用同一 writer/pipeline。

### BEH-ITEM-19-006 — concurrency

Given 两个 Runtime 用相同 expectedRevision 更新同一 Memory
When 同时提交
Then 仅一个 CAS 成功，另一个收到 MEMORY_REVISION_CONFLICT；retention worker 通过 lease 保证同一条目单 writer。

### BEH-ITEM-19-007 — redaction

Given Memory 正文含密钥、个人信息或路径
When 发 trace、error、query receipt 或审计事件
Then 事件只含 ref、kind、大小、hash、scope kind 与 redacted flag，不含正文、opaque cursor 解码值或本机路径。

### BEH-ITEM-19-008 — capability 与降级

Given Host 不支持 vector 或 secure purge
When caller 显式请求该能力
Then fail closed 并报告 capability unavailable；只有请求 auto query strategy 时才可使用关键词回落，且 resolution receipt 明示 requested/effective strategy。

### BEH-ITEM-19-009 — no silent extraction

Given extraction 未 opt-in 或模型主动提出长期记忆，When Session/Agent 完成，Then Memory write count 为零。Given policy 已启用并生成 candidate，Then只有 App/user 明确 accept 才创建一条带 source/consent provenance 的 Memory；重复 accept replay，同 candidate policy/source 漂移时拒绝。

### BEH-ITEM-19-010 — export/redaction/restart

Given同 owner 含 secure content、已删除 tombstone 与无权 Artifact ref 的 Memory，When export standard/private profile并中途 crash，Then只发布完整可校验 manifest/resource；无权/敏感项按 profile omit/redact 并列原因，credential/root/index/cursor 不出现。重启同 key 返回相同 digest，跨 owner import 不因持有 export 而获权。

### BEH-ITEM-19-011 — explicit harvest candidate lifecycle

Given Nexus/Agent harvest source refs 已获授权但 extraction policy 未启用，When terminal event 到达，Then candidate/memory writes 均为零。Given policy 已启用，prepare 只创建 bounded memory-candidate；accept 前 source/content/policy/owner/scope/consent 任一漂移都原子拒绝。accept/reject/expiry CAS 决胜且 terminal，不由模型、Tool、Skill、Hook 自动 accept。

### BEH-ITEM-19-012 — entry/content/index partial commit

Given content staged 后 entry journal commit 失败，When recovery，Then staged content 为 orphan 可清理且 Memory 不可见。Given entry 已 commit 但 index unknown，Then entry truth 保留、index Effect reconciliation_required；query receipt 明列 capability/index gap，不回滚 entry或重复外部 index write。

### BEH-ITEM-19-013 — Runtime/Mock/consumer parity

Given 同一 owner-derived CRUD/query/injection/extraction/export 与 crash fixture 进入 Runtime 和 Mock，When success、deny、stale、index unknown、candidate consent drift 与 export restart 路径执行，Then状态、稳定错误、ordering/cursor、receipt/digest 与 redaction projection 相同；Mock capability manifest 必须明确不证明 encryption、vector、secure purge 或外部 index durability。Given consumer 仅经 public facade，Then不得提交 owner override、取得 repository/index handle、解码 cursor 或把 export 当作跨 owner authority。

### BEH-ITEM-19-014 — Harvest execution identity 不跨轮

Given candidate 来源绑定 exact Run/Turn/Iteration/Model Call 且 lane 为 partial/unavailable，When prepare/accept，Then provenance 保留原 availability 与 exact refs，不能补写不存在正文或冒充 complete。Given stop→retry/restore 产生新 Operation/Turn，Then旧 candidate 不重绑；只有重新 prepare 并取得新 consent 才能 harvest 新来源，Memory owner 不写 Model/Run/Event truth。

### BEH-ITEM-19-015 — Artifact relation lifecycle / permission / single owner

Given active Memory 与同 owner、当前 exact revision、可读的 Artifact，When public/Admin/Agent 通过 `memory.artifactRelations.associate`，Then只由 Memory application service 以 expected Memory revision 写一个 outgoing relation fact；ITEM-23 Artifact write/repository/associate count均为0，返回 relation+Memory revision与同一 Operation receipt。相同 key/fingerprint replay不增写；并发 associate/rebind/remove 只有一个 CAS成功。

Given Artifact 出现新 revision、canonical delete tombstone、permission revoke 或 status port unavailable，When get/list/query/prepareInjection/export relation，Then分别投影 `stale/deleted/revoked` 或显式 unavailable；不 silent latest、不读取/注入/导出 Artifact正文、不泄漏额外 title/type/existence信息。只有 exact replacement ref + current permission + relation/Memory双 revision 的显式 rebind 才恢复 active。Given remove 或 Memory delete/retention purge，Then relation 进入 removed/tombstone并按 Memory pipeline清理；Artifact revision/content/write count不变，Artifact恢复也不复活removed relation。Runtime与Mock在state/error/CAS/redaction/omission上相同，Mock不宣称真实Artifact durability/ACL。
