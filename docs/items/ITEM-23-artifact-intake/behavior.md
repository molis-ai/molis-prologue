# ITEM-23 Artifact / Intake 行为

## 状态约束

Artifact publication 为 draft → published → archived，可由明确 mutation 产生新 revision；Candidate 为 proposed → promoted | rejected。MutationIntent 为 prepared → confirmed | expired | superseded；没有隐式 confirm。

### BEH-ITEM-23-001 — happy path

Given Agent 产出一个 ResultResource
When harvest 生成候选、App preview/promote 并确认
Then 先得到带 SourceTrace 的 Candidate，再得到 exact Artifact snapshot、mutation/checkpoint receipt；Context 消费者只读其 ref。

### BEH-ITEM-23-002 — validation / deny

Given fields 不符合 type schema、relation 跨 owner、connector 未授权或 Tool 越权限
When create/associate/harvest
Then 在 Artifact commit 前返回稳定 validation/deny 错误，Admin 与 Tool 的结果一致，审计不含正文。

### BEH-ITEM-23-003 — cancel / timeout

Given connector fetch、Harvest 或 mutation confirm 进行中
When caller 取消或 deadline 到达
Then 未提交候选/Artifact 不出现；若外部 connector 已 dispatched 且结果未知，进入 reconciliation_required，而不是报告安全取消。

### BEH-ITEM-23-004 — idempotency

Given 相同 owner、source/content hash、动作和 idempotencyKey 重复 Harvest/promote
When 输入指纹一致
Then 返回原 Candidate/Artifact receipt；输入改变则拒绝 key reuse，不产生重复 Artifact。

### BEH-ITEM-23-005 — crash / recovery

Given content resource 已移动、Artifact CAS 尚未确认或反之时崩溃
When Runtime 重启
Then journal 对账并补齐可证明步骤；无法证明 ownership/commit 的 Operation 进入 ARTIFACT_RECONCILIATION_REQUIRED，GC 不删除仍被引用资源。

### BEH-ITEM-23-006 — concurrency

Given 两个 mutation intent 基于同一 expectedRevision
When 同时 confirm
Then 仅一个成功，另一个 ARTIFACT_PREVIEW_STALE/REVISION_CONFLICT；revert 与新 update 同理，不覆盖后来 revision。

### BEH-ITEM-23-007 — redaction

Given Artifact/SourceTrace 含私人正文、URL query、token 或本机路径
When 发 trace、Card、错误或 completion evidence
Then 只发 ref、type、状态、大小、hash、来源 kind 与 redaction marker；正文通过授权的 ResultResource 读取。

### BEH-ITEM-23-008 — preview / revert 边界

Given preview 完成后 Artifact、policy 或 type schema 已变化
When confirm
Then intent 被判 stale 并要求重新 preview。Given revert 关联过外部副作用，Then 只创建本地补偿 revision，并明确 externalEffectsNotReverted。

### BEH-ITEM-23-009 — Connector lifecycle 与 partial fetch

Given authorized connector 返回两页 descriptor 并在大内容 fetch 中途断线，When discover/fetch/restart，Then cursor/receipt 可对账，未发布 chunks 不形成 Candidate/Artifact；无 remote status 时 reconciliation_required 且自动 refetch 为零。disable/revoke 阻止新请求，不改写已冻结 provenance。

### BEH-ITEM-23-010 — offline/local-first negative gate

Given Runtime 未装配 network/process/cloud/sync port，When执行 type registry、CRUD、Intake from existing ResultResource、Harvest、restart/export/purge，Then全部本地能力可完成且外部请求计数为零。Given敏感 title/fields，When list/event/error，Then只返回 redacted safe metadata/ref；显式 connector 调用之外没有隐式上传。

### BEH-ITEM-23-011 — provider exact resolution

Given App/plugin 注册两个同名 ContextSource provider revision，When create/refresh，Then只使用调用指定的 exact provider/capability receipt；缺失、disabled、undetermined 或 implementation fingerprint 漂移在 inspect/fetch 前失败，不能 silent latest 或退回另一 adapter。

### BEH-ITEM-23-012 — local directory hostile intake

Given目录包含正常文件、越 root symlink、hardlink replacement、device、敏感文件、超深/超限与扫描中途 permission loss，When local-folder intake，Then逐项 containment/identity/limit 复验，危险项按策略拒绝或使 inspection incomplete；无 ready manifest/source revision，event/error 无绝对路径/正文。

### BEH-ITEM-23-013 — public web one-shot

Given public URL redirect 到 private/metadata IP、DNS rebinding、MIME/decompression 欺骗或 fetch 中断，When create，Then每跳 fail closed，未发布 ResultResource/manifest不可读；dispatch unknown 进入 reconcile 且自动重试为零。Given成功一次 fetch，Then Runtime 不创建 cookie、subscription、timer 或后台 refresh。

### BEH-ITEM-23-014 — atomic revision publish

Given Source revision N ready，revision N+1 在 parse/chunk/index 任一阶段失败、取消或崩溃，When search/bind/restart，Then继续读取 N；N+1 staging/quarantined 不可见、partial chunks由 orphan规则清理。全部验证后一个 CAS 切换 N+1，不能出现混合 N/N+1 hit。

### BEH-ITEM-23-015 — resume 与 bad chunk isolation

Given parse 前两阶段有 durable receipt、第三阶段 crash，When resume，Then只复用 fingerprint完全相同且 committed 的阶段；external fetch unknown不重放。Given一个 chunk digest/index entry 损坏，Then该 manifest/quarantined chunk不返回；完整性要求全量时整个新 revision保持未发布。

### BEH-ITEM-23-016 — search cursor / citation truth

Given相同 source revision/query/filter/cursor重复 search，When index不变，Then结果排序与 cursor byte-stable。Given actor/query/filter/source/index revision 变化，Then `SOURCE_CURSOR_INVALID` 并要求显式 reopen。每个 citation 固定 exact chunk/digest/provenance；summary 不冒充原文。

### BEH-ITEM-23-017 — ContextPack pre-dispatch binding gate

Given binding 创建后 Source 被 archive/delete/revoke、chunk/resource 不可读或 binding expired，When Function/Agent 准备 Provider dispatch，Then ITEM-11 复验失败，Provider调用次数为零；不静默切到 current/latest Source revision。有效 binding 只暴露选中 chunks 与有界 citations。

### BEH-ITEM-23-018 — remove/archive/delete separation

Given同一 Source 被两个 Context binding 与一个 Artifact relation引用，When remove第一个 binding，Then Source、第二 binding、Artifact与资源不变。When archive，Then新 binding/refresh拒绝但授权 replay按合同。When confirmDelete，Then先撤授权/key再 tombstone/cleanup，绝不级联删除 AppData/Artifact 产品对象。

### BEH-ITEM-23-019 — connector checkpoint and unknown

Given connector page fetch 成功但 index publish 前 crash，When恢复，Then checkpoint不前移；可从旧 checkpoint重新读取已知无副作用页。Given remote fetch 已 dispatch 且 terminal未知，Then checkpoint冻结、operation reconciliation-required、自动 refetch=0。auth/schema/MIME drift 在新 publish 前拒绝。

### BEH-ITEM-23-020 — Nexus/consumer product boundary

Given Flyleaf Source、Nexus Library/Source 或 Pocket Museum Exhibit DTO，When App 接入 ContextSource，Then App 只投影 opaque/local/web/connector input 与保存 SDK exact refs/receipts；SDK 不复制产品字段、标签、收藏、页面、workspace、UI或 lifecycle。Nexus通用 intake/harvest/references 能力以 reshape 下沉，产品退休不构成 drop 证据。
