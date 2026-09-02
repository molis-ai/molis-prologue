# ITEM-32 ContextSource 行为

`WO-ITEM-32-001-A` 已验收 Domain provider `kind`：`local-file|local-folder|public-web|connector`。未知字面为 `SOURCE_INPUT_DENIED`。inspect / fetch / fingerprint 仍归 001 整页。

`WO-ITEM-32-001-B` 已验收 Domain folder `maxDepth 0..64`。decode / 越界一律 `SOURCE_INPUT_DENIED`。glob / walk 仍归 001 整页。

`WO-ITEM-32-001-C` 已验收 Domain folder `maxFiles 1..10000`。decode / 越界一律 `SOURCE_INPUT_DENIED`。glob / walk 仍归 001 整页。

`WO-ITEM-32-001-D` 已验收 Domain web `redirectLimit 0..10`。decode / 越界一律 `SOURCE_INPUT_DENIED`。URL / DNS / fetch 仍归 001 整页。

`WO-ITEM-32-001-E` 已验收 Domain search `limit 1..200`。decode / 越界一律 `SOURCE_INPUT_DENIED`。cursor / hash / filter 仍归 001 整页。

`WO-ITEM-32-001-F` 已验收 Domain index-manifest `state`：`staging|ready|quarantined`。未知字面为 `SOURCE_INPUT_DENIED`。revision 9 态 / publish 仍归 001 整页。

## 状态约束

Source revision 只能沿 `staging → parsing → indexing → ready | degraded | reconciliation-required` 推进；archive/delete 产生新 CAS 状态，不改写 ready 历史。Binding 和 cursor 永远固定 exact source revision。任何 provider、Host、authorization 或 checkpoint 事实不确定时 fail closed。

### BEH-ITEM-32-001 — provider exact resolution

Given App/plugin 注册两个同名 provider revision，When create/refresh，Then 只使用调用指定的 exact provider/capability receipt；缺失、disabled、undetermined 或 implementation fingerprint 漂移在 inspect/fetch 前失败，不能 silent latest 或退回另一 adapter。

### BEH-ITEM-32-002 — local directory hostile intake

Given 目录含正常文件、越 root symlink、hardlink replacement、device、敏感文件、超深/超限且中途 permission loss，When local-folder intake，Then 每项重验 containment/identity/limit；危险项被拒绝或使 inspection incomplete，无 ready revision，event/error 无绝对路径与正文。

### BEH-ITEM-32-003 — public web one-shot

Given public URL redirect 到 private/metadata IP、DNS rebinding、MIME/decompression 欺骗或 fetch 中断，When create，Then 每跳 fail closed，未发布 ResultResource/manifest 不可读；dispatch unknown 进入 reconcile 且自动重试为零。成功一次 fetch 后不创建 cookie、subscription、timer 或后台 refresh。

### BEH-ITEM-32-004 — atomic revision publish

Given revision N ready，N+1 在 parse/chunk/index 任一阶段失败、取消、超时或崩溃，When search/bind/restart，Then 继续读取 N；N+1 staging/quarantined 不可见，partial chunks 按 orphan 规则清理。全部验证后一个 CAS 切换 N+1，不能出现混合 hit。

### BEH-ITEM-32-005 — resume 与 bad chunk isolation

Given 前两阶段有 durable receipt、第三阶段 crash，When resume，Then 只复用 fingerprint 完全相同且 committed 的阶段；external fetch unknown 不重放。Given chunk digest/index entry 损坏，Then quarantined chunk/manifest 不返回；全量完整性策略下整个新 revision 保持未发布。

### BEH-ITEM-32-006 — search cursor / citation truth

Given 同 source revision/query/filter/cursor 重复 search，When index 不变，Then 排序与 cursor byte-stable。Given actor/query/filter/source/index revision 变化，Then `SOURCE_CURSOR_INVALID` 并显式 reopen。citation 固定 exact chunk/digest/provenance；summary 不冒充原文。

### BEH-ITEM-32-007 — ContextPack pre-dispatch gate

Given binding 创建后 Source 被 archive/delete/revoke、chunk/resource 不可读或 binding expired，When Function/Agent 准备 Provider dispatch，Then ITEM-11 复验失败且 Provider 调用次数为零；不切到 current/latest revision。有效 binding 只暴露 selected chunks 与有界 citation facts。

### BEH-ITEM-32-008 — remove/archive/delete separation

Given 同一 Source 被两个 Context binding 与一个 Artifact relation 引用，When remove 第一个 binding，Then Source、第二 binding、Artifact 与资源不变。When archive，Then 新 binding/refresh 拒绝。When confirmDelete，Then 先撤授权/key，再 tombstone/cleanup，绝不级联删除 AppData/Artifact；并发 delete/refresh 只有一个 CAS 成功。

### BEH-ITEM-32-009 — connector checkpoint、cancel 与 unknown

Given connector page fetch 成功但 publish 前取消、超时或 crash，When 恢复，Then checkpoint 不前移；可从旧 checkpoint 重读已知无副作用页。Given remote fetch terminal unknown，Then checkpoint 冻结、operation reconciliation-required、自动 refetch=0。auth/schema/MIME drift 在新 publish 前拒绝。

### BEH-ITEM-32-010 — Mock、安全、local-first 与产品边界

Given Runtime 未装配 network/connector，When 使用 local opaque refs、索引、搜索、重启与绑定，Then 本地路径可完成且外部请求计数为零；Mock 不宣称真实 OS grant、secure delete 或网络隔离。Given 私人正文、URL query、token、本机路径或产品 Source/Library/Exhibit DTO，When 发 event/error/receipt 或接入 App，Then 只保留安全 ref/hash/count/provenance，产品字段与生命周期留在 App，Artifact promotion 只能调用 ITEM-23 application service。

## BEH-ITEM-32-011 — module-local core 等价迁移

六个已accepted纯Domain validator迁入`context-source/core/domain`后，所有正常、非法与边界输入结果必须与迁移前逐字等价；旧flat owner、shim、重复validator与core反向依赖为0。模块仍未装配且public unavailable，迁移不得产生I/O或状态变化。
