# ITEM-22 Plugin / Extension 行为

## 状态约束

Plugin lifecycle 为 inspected → prepared → installed_disabled → enabled → disabled → uninstalled。prepared intent 不等于安装；enabled 不等于跳过各能力的运行时 policy。

### BEH-ITEM-22-001 — happy path

Given 本地 Plugin 包和已存在的 exact Skill/MCP/Hook refs
When inspect、prepareInstall、用户确认权限 diff、accept 并 enable
Then 返回冻结 snapshot/effective permission receipt，各能力通过自己的 service 可解析，Plugin 没有独立执行通道。

### BEH-ITEM-22-002 — validation / deny

Given manifest 无效、依赖缺失、申请 hard-denied 权限或 source 越授权根
When inspect/prepare/accept
Then 返回相应稳定错误，registry/loader 未改变，包内脚本没有执行，并留下脱敏 deny 审计。

### BEH-ITEM-22-003 — cancel / timeout

Given prepare、激活或动态 handler 注册进行中
When caller 取消或 deadline 到达
Then 未 commit 的步骤清理 staging；已 commit 但未激活的 Plugin 保持 installed_disabled，不能报告 enabled。

### BEH-ITEM-22-004 — idempotency

Given 相同 source hash、owner、动作和 idempotencyKey 被重复提交
When 输入指纹相同
Then 返回同一 intent/snapshot/receipt；若 source 或 permission diff 改变则拒绝 key reuse，要求重新 prepare。

### BEH-ITEM-22-005 — crash / recovery

Given registry commit 后、能力激活 receipt 前崩溃
When 重启扫描 lifecycle journal
Then 通过各 registry snapshot 对账；可证明未完整激活则回到 installed_disabled，未知外部激活进入 PLUGIN_RECONCILIATION_REQUIRED，不自动执行包代码。

### BEH-ITEM-22-006 — concurrency

Given enable/disable/update/uninstall 与 invocation 并发
When CAS 竞争
Then 每个生命周期 revision 只有一个 writer；新 invocation 按最新 committed enabled 状态解析，已冻结 invocation 不 silent 换版本，uninstall 在 in-use 时返回 PLUGIN_IN_USE。

### BEH-ITEM-22-007 — redaction

Given manifest、source path、MCP auth attribution 或 handler error 含敏感数据
When 输出 permission diff、trace 或错误
Then 只含 capability 名、范围摘要、opaque refs、hash 与 redaction marker；不含绝对路径、auth、正文或 stack locals。

### BEH-ITEM-22-008 — dynamic Tool 与 remote deny

Given Plugin 声明动态 Tool 或远程 marketplace source
When trusted loader 未提供 handler，或 V1 请求 remote catalog
Then Tool capability 标为 unavailable，远程请求返回 PLUGIN_REMOTE_UNAVAILABLE；两者均不得被 mock 或 manifest 伪装为 executable。

### BEH-ITEM-22-009 — remote search/share/publish P2 boundary

Given V1 composition 调用 search/fetch/publish/unpublish，When无 P2 adapter，Then统一 `PLUGIN_REMOTE_UNAVAILABLE`、网络/remote mutation count=0、无伪 URL。Given未来 P2 adapter 收到签名/license 不合格结果或 publish receipt unknown，Then fetch/install fail closed；publish 进入 reconciliation_required 且同内容不自动重发，远端声明不改变本地 effective permission。

### BEH-ITEM-22-010 — multi-registry activation crash windows

Given Plugin registry 已提交 installed-disabled，但只完成部分 Skill/MCP/Hook/Tool attachment，When崩溃并恢复，Then逐 receipt 对账，已知 partial 保持 disabled 并幂等补清理/重试；任何外部 handler activation 结果未知进入 reconciliation-required，不报告 enabled、不执行包内代码。

### BEH-ITEM-22-011 — source replacement / intent expiry

Given inspect/prepare 后包文件、manifest、依赖、权限或 policy 改变，When accept，Then fingerprint/expiry 复验失败，registry/attachments/loader writes 为零，必须重新 prepare；仅权限收紧也不能静默沿用旧 intent。

### BEH-ITEM-22-012 — dynamic Tool isolation

Given declaration 声称 safe_read 而 handler 需要写/网路，handler hash 不匹配，或 Plugin disabled，When resolution/invoke，Then effective effect 为 unknown 或拒绝，Tool broker dispatch 为零；已冻结 invocation 不切换新 handler，新 invocation 不能解析 disabled revision。

### BEH-ITEM-22-013 — uninstall/shared dependency

Given两个 Plugin 引用同一 Skill/MCP/Hook/Tool snapshot，When卸载其中一个，Then只移除其 attachment 与动态 handler binding，共享资源/另一 Plugin 保持；in-use frozen Run 不被销毁，uninstall receipt 明列 retained bindings。

### BEH-ITEM-22-014 — Nexus boundary

Given Nexus 的 Skill/MCP/Hook/extension 组合能力，When形成 Plugin snapshot，Then只打包 exact refs、permission diff、attachment/provenance 与统一执行 owner；Nexus plugin/settings UI、route、built-in content、产品 handler、Shell loader 与产品 DTO 排除。Nexus 退役不允许删除通用 runtime attachment/permission/recovery 能力。
