# ITEM-22 Plugin / Extension 行为

`WO-ITEM-22-001-D` 已验收 Domain secret `kind`：`environment|credential-file`。未知字面为 `PLUGIN_INVALID_MANIFEST`。source / Host 注入仍归 001-A 整页。

`WO-ITEM-22-001-E` 已验收 Domain secret setup `status`：`configured|missing|denied|unavailable`。未知字面为 `PLUGIN_INVALID_MANIFEST`。Host 注入 / fingerprint 仍归 001-A 整页。

`WO-ITEM-22-001-F` 已验收 Domain lifecycle `state`：`installed-disabled|enabled|disabled|uninstalled|reconciliation-required`。未知字面为 `PLUGIN_INVALID_MANIFEST`。转移表 / Host 注入仍归 001-A 整页。

`WO-ITEM-22-001-REQ` 只证明单条 `PluginSecretRequirement` 六键信封：必须调用 001-D。未知 source / extra `value`/`path` / 空 id / `required=1` 为 `PLUGIN_INVALID_MANIFEST`。不解数组冲突。不 persist。不注入。不得把 001-A 整页标 ready。fixture `FX-ITEM-22-012`。

`WO-ITEM-22-001-ID` 已验收 identity 信封：闭集 `{ schemaVersion, id, version }`。`schemaVersion` leftover 钉恰好 `"1"`。`id`/`version` leftover 钉 identity。extra 含 `skills` / `requiredSecrets` / `fingerprint`。不解 requiredSecrets 数组长度/冲突。不 persist。不调用 001-D / 001-E / 001-F / 001-REQ。不得把 001-A 整页标 ready。fixture `FX-ITEM-22-013`。

`WO-ITEM-22-001-TICKET` 已验收 Plugin install intent 核心信封：闭集 `{ ref, policyRevision, expiresAt }`。`ref` leftover 钉 ExactRef `"plugin-install-intent"`。`policyRevision` leftover 钉 identity。`expiresAt` leftover 钉 identity。hashes / `permissionDiff` extra。不解 Date / digest / persist。不调用 ID / REQ。不发明 `PLUGIN_INTENT_INVALID`。不得把 001-A 整页标 ready。fixture `FX-ITEM-22-014`。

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

### BEH-ITEM-22-008 — dynamic Tool 与 Catalog deny

Given Plugin 声明动态 Tool 或 Catalog source
When trusted loader 未提供 handler，或 source capability/authorization/digest 不成立
Then Tool capability 标为 unavailable，Catalog 返回稳定 deny/unavailable 且 fetch/registry/execute count=0；两者均不得被 mock、manifest 或远端 metadata 伪装为 executable。

### BEH-ITEM-22-009 — Catalog source / PackageDraft boundary

Given opaque local/fixed-git source，When inspect/fetch，Then exact commit/content digest 生成 inert PackageDraft，代码执行、registry mutation 与 permission grant 均为 0；随后必须回到 local inspect/scan/permission/prepare/accept。Given P1 static-index adapter 遇 redirect/DNS/MIME/signature drift 或 terminal unknown，Then fail closed/reconcile 且自动 refetch=0。Given App 提供 P2 ecosystem adapter，Then它只实现同一 port，不暴露 market search/ranking/account/publish API，也不成为 registry writer。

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

### BEH-ITEM-22-015 — requiredSecrets 聚合与 setup gate

Given Plugin 与 exact Skill dependencies 声明相容的 environment/credential-file requirements，When inspect/prepare，Then按 canonical owner+requirement 去重，permission/setup diff 只显示 id/kind/status/setupHintCode，值/binding/path/父进程 env 均不可见；install 可保持 installed-disabled，实际 enable/invoke 仍由对应域与 ITEM-13 Host gate。Given injectionName 冲突、required binding missing/stale/denied、installer/handler 试图读取 binding/value/path，Then `PLUGIN_SECRET_REQUIREMENT_CONFLICT` 或 setup-required，registry activation/handler/skill/process dispatch=0；错误/event/audit/Mock state 中 secret canary 命中数=0。
