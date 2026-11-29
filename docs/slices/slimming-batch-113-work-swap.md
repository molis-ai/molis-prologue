# 113-7 换包清单：消费 App 要跟着改的接口与行为

本文给消费 App（首个是 Molis Work）在 `113-7` 唯一一次换包时对照使用，合同见 [slimming-batch-113.md](./slimming-batch-113.md)。

- 只列 SDK 公开面与可观察行为的变化，不列 App 内部文件。
- 基线是 `@prologue/sdk@0.1.0-rc.4`（上游 `8c80bab3`）。
- 每条标出来源 PR。标「未合入」的仍在分支上，合入前可能还会变。

分四类：

- **A. 必须改**：不改就编译红或开跑失败。
- **B. 行为变了**：不改不会崩，但结果和以前不同。
- **C. 新增**：可选使用。
- **D. 注意事项**：用法上的约束。

## A. 必须改

### 删除或改名的导出

| PR | 删除 / 改名 |
|---|---|
| #152 | `createPluginCatalog`、`PluginCatalog`、`Catalog*`；`Refine*`；`Harness*`、`createHarnessRegistry`、`BUILTIN_HARNESS`、`Runtime.harnesses`；`AcceptanceRule`、`BoundAcceptance`、`verifyAcceptance`、`proposeRepair`；`Claim*`、`createClaimRegistry`；`Intervention*`、`createInterventionStore`；`CollaborationStrategy`、`BUILT_IN_STRATEGIES`、`merge` |
| #153 | `neutralizeFakeMarkers`、`DEFAULT_EXPORT_LIMITS`；`ContextItem(Input).personApproved` |
| #154 | `DEFAULT_INPUT_REMINDERS`、`AppRefResolver`、`InputRemindersConfig`、`InputHandling*`、`InputKind`、`InputImpact`、`InputTarget`、`InputTreatment`；`createRuntime({ appRefs })`、`config.agent.inputReminders`；`receipt.handling` / `receipt.handlingRevisions`；`SystemToolInput.inputRefs` → `inputsRead` |
| #155 | `LeavePlanTicket`；`DomainRegistrar.revoke(pluginId)` → `withdraw(pluginId)`；`leavePlan()` 不再收 ticket / `currentPlanFingerprint` / `currentPolicyFingerprint`，现为 `leavePlan({ limits? })` |
| #159 | `createCircuitBreaker`、`DEFAULT_BREAKER_LIMITS`、`BreakerLimits`、`CircuitBreaker`、`Trip`、`TripReason`；`config.agent.breaker` → `config.agent.repeatNotice`；`circuit-tripped` 事件、`RunState "circuit-tripped"`、`TerminalOutcome "tripped"` → 非终态事件 `repeat-noticed { kind, count, tool? }` |
| #161 | `assertShapeUnchanged`；两处类型上的 `shapeFingerprint` |
| 本 PR | `@prologue/sdk/node`：`verifyNodeStorageContents`、`NodeStorageVerificationOptions`（离线取证删除，无替代）；`NodeRecoveryCloseFailure`（`close()` 幂等，失败是普通 `STORAGE_*` 错误）；`createHeadlessHost` / `HeadlessHost` / `HeadlessHostOptions` → `createNodeHost({ detached: true, allowedRoots, envCredentials, env })`，`credentialRefs` → `NodeHost.envCredentials`（引用或 `"missing"`）。`NodeHostOptions.memoryStorageFormat`、`exclusiveOwner` 删除；`memoryObservationCache` → `observationCache`；`NodeRecoveryInspectionInput` / `NodeRecoveryMaintenanceInput` 的 `memoryStorageFormat` 删除。`HostStorage.mountMemory`、`ScopedStorage.mountMemory()` 删除；`HostStorage.discard` 不再收 `syncDirectory`。`NodeRecoveryMaintenance.purgeMemory` 返回 `{ storageFiles }` → `{ status: "purged" \| "already-absent" }` |
| #162 | `CharacterState`、`CharacterRegistry.publish`、`MAX_SKILL_BODY_CHARS`（改为可配 `maxBodyChars?`）、`assertIndexFrozen`、`assertPinnedSource` → `assertSkillSource`；`freeze` / `prepareHandoff` 不再收 `knownTools`；Skill / Character 及其引用上的 `version`，角色的 `state` / `memoryPolicy`，Skill 的 `autoSelectable` / `shape` / `fingerprint` / `forAutoSelection`；`SkillResource.kind` 改为任意字符串；`persona` 改为可选 |

### 删除或改名的错误码

App 若按错误码分支，要改：

| PR | 错误码 |
|---|---|
| #152 | `CLAIM_NOT_REENTRANT`、`INTERVENTION_*`（3 个）、`COLLABORATION_*`（2 个）、`PLUGIN_CATALOG_INVALID`、`REFINE_*`（2 个） |
| #153 | `DELIVERY_BODY_UNSAFE`、`CONTEXT_INBOUND_HELD`、`CONTEXT_RULE_CONFLICT` |
| #154 | `AGENT_INPUT_REF_REJECTED` |
| #155 | `AGENT_LEAVE_PLAN_STALE` |
| #161 | `MCP_SHAPE_DRIFTED` |
| #162 | `SKILL_VERSION_REQUIRED`、`SKILL_PERMISSION_ESCALATION`、`SKILL_DISCOVERY_INVALID`、`SKILL_SCAN_REJECTED`、`CHARACTER_ESCALATION`、`CHARACTER_BINDING_UNAVAILABLE`；`SKILL_SOURCE_NOT_PINNED` → `SKILL_SOURCE_INVALID` |

### 新增的必填参数

- **#162**：`createGitSkillFetcher({ …, egress: { loopback?, resolveHost } })`，并导出 `GitEgress`。
  - `loopback` 传给 Host 的那个 `network.loopback` 开关。
  - `resolveHost` 传 Host 用的那份域名解析（Node 上就是系统 DNS）。

## B. 行为变了

### 审批与权限

1. **批准不再自动过期（#155）。**
   - 原来默认 10 分钟后自动判拒；依赖这一点的 App 要自己给有限 TTL，或在界面上处理。
   - 运行结束、取消或显式拒绝仍会关闭待批。
   - 同指纹的已批 Effect 不再跨会话复用。
2. **记住的规则（#158）**：
   - 可能带新字段 `escalation?` / `grants?`。落到 App 统一权限服务时要一并保存，否则记住的出沙箱 / 额外授权会丢。
   - 工具记住按工具名；命令记住仍按完整 argv 前缀。
3. **插件停用 / 卸载（#155）**：`disable()` / `uninstall()` 不会让 SDK 清用户的长期授权。

### 运行控制

4. **重复只提醒（#159）。**
   - 重复失败、重复调用不再中止运行，改为给模型一次中立提醒，并发 `repeat-noticed` 事件。
   - 仍会让运行停下的条件：`maxTurns`、墙钟期限、token / 费用 / `maxToolCalls` 预算、目标停滞上限、护栏、取消与转向。
5. **子代理上限（#159）**：子代理 `maxTurns` 被夹到父级上限；模型给子代理的 `maxTurns` / `maxToolCalls` 现在真正生效。
6. **断线自动重发（#157）。**
   - 回复开始后、首字节前断线，默认自动重发，总共最多 2 次（`RetryPolicy.maxUnansweredAttempts` 可配）。
   - 用尽后错误带 `retryable: true`，`PrologueError.providerReason` 给出闭集原因。
7. **代理环境变量（#157）**：未传 `network` 的 Node Host 会读 `https_proxy` / `HTTPS_PROXY` / `http_proxy` / `ALL_PROXY` / `NO_PROXY` / `SSL_CERT_FILE`。

### 工具与入参

8. **未知工具名不再报错（#154 / #156）。**
   - `toolNames`、角色 `tools` 里不存在的名字会被滤掉，每跑发一条 `tool-names-ignored` 诊断，不报错。
   - 旧配置里的 `"acknowledge-inputs"` 可以删掉。
9. **模型看不到输入编号（#154）**：App 若要关联输入，需要自己把编号交给模型。
10. **入参静默剥离（#161）。**
    - 模型多传的、未声明的键在执行前被剥掉，不再报错。
    - 没声明 `workspace` 的工具传了 `workspace` 会被拒。
    - MCP 工具形状变化时按最新形状照常调用；服务端不再提供的工具报 `TOOL_UNAVAILABLE`。
11. **宽容读取（#161）**：持久化事件的未知字段读时忽略；导出包不再因 `formatVersion` 不同被拒。
12. **`edit` 多处命中（#156）**：查找文本命中多处、又没传 `replaceAll: true` 时，报错并给出行号；原来是静默改第一处。

### 数据与内容

13. **真凭据文件读不到，也被策略硬拒（#153 / #158）。**
    - 包括 `.env` / `*.env` / `.env.*`（模板除外）、`.pem`（公开证书名除外）、`.p12` / `.pfx`、`id_rsa` / `id_ed25519` / `id_ecdsa` / `id_dsa`、`.npmrc`、`.netrc`、`.git-credentials`、`.pypirc`、`.pgpass`、`.ssh`、`.aws`。
    - 模板、公钥、`src/credentials/` 源码现在可读可改。
14. **Agent 间消息（#153）**：消息里的真密钥打码后照常送达。
15. **数据源（#153）**：读必须走只读方式打开的连接；UPSERT 改为行变更走审批。

### 存储（本 PR）

19. **单一 SQLite 存储。**
    - Node 与 Tauri 都是落盘位置下一个 `records.sqlite`（WAL），所有 kind 一张表。
    - 旧 `records/<kind>/<id>.json` 在第一次打开时一次性导入，旧目录改名为 `records.migrated` 留作备份。
    - 导入提交之后旧目录里写 `.prologue-imported` 哨兵；库被挪走也不会再导一遍。
    - 读不成封套的文件跳过，名单在 `records.migrated/import-skipped.json`。
    - 某一条插不进去（磁盘满、I/O）则整次导入失败，什么都不算导过。
    - 另一个进程正在导入时，晚开的那个最多等约 60 秒，超过报 `STORAGE_UNAVAILABLE`。
20. **错误码的意思变了。**
    - `STORAGE_CONFLICT` 只表示版本冲突。
    - 锁等待超时、提交之前的失败都报 `STORAGE_UNAVAILABLE`：确定没写，可以再试。
    - 只有提交本身失败才报 `STORAGE_RECONCILE_REQUIRED`。
    - 磁盘满或配额用尽报 `STORAGE_QUOTA_EXCEEDED`。
    - 开库时只有 SQLite 认定的坏文件才报「库坏了」（`STORAGE_RECONCILE_REQUIRED`）；权限、路径问题报 `STORAGE_UNAVAILABLE`。
21. **坏行不拖垮整个 kind。**
    - 列表和批量观察跳过读不出的那一行，在 `damaged` 里点名，游标照常。
    - 精确 `get` 仍报 `STORAGE_RECONCILE_REQUIRED`；按版本 0 写可以覆盖它，`purge` 能删掉它。
22. **列表游标格式变了**：现在是 `~<id>`；升级前保存的游标报 `STORAGE_KEY_INVALID`，从头再列即可。
23. **恢复句柄**：
    - inspection 只读打开，盘上什么都不变（不建库、不建 `-wal`/`-shm`、不导入不改名）。
    - inspection / maintenance 打开时鉴权一次，之后每次调用只过 App 的同步 `assertCurrent` 与取消。
    - `purgeMemory` 幂等：目标已不在答 `already-absent`。
24. **观察读**：Node Host 对所有 kind 都提供 `observations(kind)`。App 若自己包了 `host.storage.get` / `list` 做计数或注入，读路径可能已经不经过它们。

### Skill 与角色

16. **Skill / Character 无版本（#162）。**
    - 只按 `id` 识别，保存即生效，没有发布步骤。
    - 角色绑的 Skill / MCP / 模型有一样用不了时，跳过那一项，不再整次拒绝。
    - 没声明参数 schema 的 Skill 只替换 `$ARGUMENTS`。
17. **安装扫描（#162）。**
    - 结果进安装结果的 `warnings`，不再拒装。
    - 它只是一条如实的信息，SDK 不触发任何确认；怎么展示由 App 决定。
18. **git 安装来源（#162）。**
    - 支持分支、标签、短 SHA。
    - 私有仓库请用 HTTPS（`SSH_AUTH_SOCK` 仍被 Host 拦）。
    - 私网、链路本地、云元数据地址报 `NETWORK_TARGET_DENIED`，git 不会启动。

## C. 新增（可选）

- `EffectChain.endRun`、`PolicyRule.escalation?` / `grants?`、`InnerCallScope`、`QueueDeps.retry?`。
- `ProviderReason`、`ThinkingBudget`、`PrologueError.retryable?` / `providerReason?`。
- `NodeNetworkOptions.env?`、`RetryPolicy.maxUnansweredAttempts?`、`ModelNetworkInspect.unanswered?`。
- `RepeatKind`、`RepeatNoticeLimits`。
- `MemoryImportReceipt.unreadable`、`StoredEnvelope.contentDigest?`。
- `AuditKind "tool-names-ignored"`、`edit` 的 `replaceAll?`。
- `StructuredMode "auto"`、`strict?`、`JsonSchema` 索引签名、可选 `formatVersion`。
- `SkillReceipt.contentFingerprint`、Skill 安装结果 `warnings`、`maxBodyChars?`。
- 本 PR：`StorageListPage.damaged?`、`StorageObservation.damaged?`、观察分页结果的 `damaged?`、`RegistryScanPage.damaged?`；`NodeHostOptions.detached?` / `allowedRoots?` / `envCredentials?` / `env?` / `observationCache?`；`NodeHost.envCredentials`。

## D. 注意事项

- **本地 git 来源只收 App 自己给的路径（#162 及其后续）。**
  - 本地路径和 `file://` 由 git 直接读，不经 Host 路径闸。
  - 不要把目录列表、包声明或模型输出里的本地路径转手交进来。
  - 只想读授权根里的内容，用 `kind: "directory"`。

## 未合入分支（合入后并入上面各节）

- **plugin / scenario-pack / tool 去版本**：
  - `PackSource` → `PackageSource`，`ToolContribution` → `ContributedTool`。
  - `permissionUnion` 返回 `PermissionSummary`（含 `contributedTools`）。
  - 清单去 `version`，`permissions` 改为可选，`digest` 改为可选。
  - 删 `ScanVerdict` 与 `scan` 钩子，删 `fingerprintShape`。
  - 新增 `packResolver` / `PackResolver`、审计种类 `pack-restore-failed`。
  - 插件 / 包贡献系统工具名一律拒绝。
- **效应 5 档**：
  - `EffectKind` 为 `read | local_write | exec | external_send | destructive`。
  - `AgentMode` 收为 2 态；删 `PermissionMode` / `PosturePreset*` / `ApprovalPosture`，新增 `ApprovalPolicy` 等。
  - 界面操作按站点问一次；升级后旧的界面批准会各再问一次。
- **记忆**：
  - 授权请求带 `operation: MemoryOperation`。
  - `MemoryPromotion*` 类型改名，删 `verifyPurgeCoverage`。
  - 清理不存在的条目回 `STORAGE_NOT_FOUND`。
