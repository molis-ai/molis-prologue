# 113-7 换包清单：消费 App 要跟着改的接口与行为

本文给消费 App（首个是 Molis Work）在 `113-7` 唯一一次换包时对照使用，合同见 [slimming-batch-113.md](./slimming-batch-113.md)。

- 只列 SDK 公开面与可观察行为的变化，不列 App 内部文件。
- 基线是 `@prologue/sdk@0.1.0-rc.4`（上游 `8c80bab3`）。
- 最后一个改 Work 接口的 PR：#199，合入提交 909b992a4aa187c72e627e6abfe99fee28ca762b；此后各刀不改 Work 接口。
  - 例外（都只放宽，不删不改名）：
    - R4-16 #203（[resource-source](./slimming-batch-113-work-swap/resource-source.md) A1）：`ResourceDeclaration.byteLength` 从 `number` 改为可选（流式暂存不预给长度）。只有拿到别处传来的声明、把它当 `number` 读的代码受影响；其余带 `byteLength` 的公开类型都没变。
    - R4-04 #204（[tool-concurrency](./slimming-batch-113-work-swap/tool-concurrency.md)）：模型消息 `image.mediaType` 从 `"image/png"` 放宽为 `"image/png" | "image/jpeg" | "image/webp"`（只增值，统筹已批准）。
    - R4-08 #207（[workspace-relax](./slimming-batch-113-work-swap/workspace-relax.md) D）：`READ_ONLY_METADATA` 的字面元组变窄为 `[".git", "node_modules"]`。低影响：Work 没有引用它。
    - 换包前补的一刀（[memory-recipe-filter](./slimming-batch-113-work-swap/memory-recipe-filter.md) A，用户 2026-12-02 定）：`MemoryRecallFilter.namespace` 从 `string | null` 放宽为也收名单；`AgentStartInput.memory.filter` 新增、可选。
    - 换包前补的一刀（[board-attribution](./slimming-batch-113-work-swap/board-attribution.md) A，用户 2026-12-02 定）：新增类型 `BoardRunStamp`，`TaskNode.addedIn` / `revisedIn`、`NodeReport.madeIn` 与板写入口的 `madeIn` 都是新增可选字段。
    - 换包前补的一刀（[read-restriction-scopes](./slimming-batch-113-work-swap/read-restriction-scopes.md) A，用户 2026-12-02 定）：`MemoryReadRestriction.scopes` 新增、可选。
    - 换包前补的一刀（[mcp-tool-annotations](./slimming-batch-113-work-swap/mcp-tool-annotations.md) A，用户 2026-12-02 定）：`McpToolSpec.annotations` 新增、可选；`McpLiveSession.trustReadOnlyHint?` 新增，`McpStdioSession` / `McpHttpSession` 多一个 `trustReadOnlyHint` 字段。
    - 换包前补的一刀（[sessions-reach](./slimming-batch-113-work-swap/sessions-reach.md) A，用户 2026-12-02 定）：`createRuntime({ sessionsReach })` 新增、可选，新导出类型 `SessionsReach`。
    - 换包前补的一刀（[watched-step-kept](./slimming-batch-113-work-swap/watched-step-kept.md)，用户 2026-12-03 定）：公开类型不变，只是行为修正。
    - 换包前补的一刀（[untrusted-cap](./slimming-batch-113-work-swap/untrusted-cap.md)，用户 2026-12-03 定）：`config.context.maxUntrustedChars` 新增、可选；新 Run 事件 `context-truncated`；`ContextItem.cut` 新增、可选。不声明就不截：要保持原来按 20000 截，App 自己传这个配置。
    - 换包前补的一刀（[durable-off-pool](./slimming-batch-113-work-swap/durable-off-pool.md)，统筹 2026-12-04 定）：无删除或改名、无新增必填。**必须改一处**：共用容量（内存池、存盘）满了改报新码 `RESOURCE_CAPACITY_FULL`，按文字认池满的换成按码判。`publishedBytes` 含义变窄（不再含存盘的，改记新的 `storedBytes`）；新增可选 `config.resource.publish.maxStoredBytes`（默认不设）、`runtime.sessions.previewPurgeMany` / `purgeMany`、`EffectChain.reviewsOf`；清会话的预览 `resources` 把审阅也数进去、数会变大。
  - R4-09（[assembly-config](./slimming-batch-113-work-swap/assembly-config.md)）只加可选配置字段与可选参数（`config.tool.questionnaire`、`config.source.maxParallelReads`、`validateQuestionnaireAnswer` / `createSourceRegistry` 的可选末参），不改既有形状；行为变化见该文件 B 节。
- 每条标出来源 PR。
- **113-7 上游已收口（2026-11-30）**：#152–#179 的条目直接写在本文件；#180 起每一刀的条目写在 [各刀分文件](./slimming-batch-113-work-swap/README.md) 里。收口时已把各分片 A 节（必须改）全部并进本文件 A 节，并在文末列出 [分片索引](#分片索引)。**本文件 A 节 + 分片索引就是全集**：A 节可以直接对着改；B / C / D 的全文留在各分片里，按索引逐个看。没做、留给后续的项见 [未做清单](./slimming-batch-113-work-swap/not-done.md)。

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
| #166 | `MemoryPromotionLatch` → `MemoryPromotionPolicy`（`{ policy, version, decide, onPromoted? }`，删 `undo`）；删 `MemoryPromotionPreparation`、`MemoryPromotionApplied`、`MemoryPromotionReceipt`、`MemoryPromotionPendingError`；删 `CandidateDecisionReceipt`、`CandidateBox.reconcileDecision`、候选态 `"cancelled"`；删 `verifyPurgeCoverage`（`bindMemory()`、`NodeRecoveryInspection`、`NodeRecoveryMaintenance` 三处）与 `MemoryPurgeCoverageInput` / `MemoryPurgeCoveragePage`；`MemoryPolicyAction` 改为 `"read" \| "write" \| "approve"`（矩阵 `actions` / `deniedActions` 要改写）；`MemoryAuthorizationRequest.action` 随之为三值；删矩阵 `read.unclassifiedModes`；`memoryKeywords(text, maxKeywords?)` |
| #167 | `PackSource` → `PackageSource`（`{ kind: "inline" \| "directory" \| "git", … }`，git 用 `ref`）；`ToolContribution` → `ContributedTool`（`{ registration: ToolRegistration, executor }`）；`ScanVerdict` 与 `InstallDeps.scan`；`ToolIdempotency` → `ToolRegistration.idempotent?: boolean`；`ToolRegistration.version`、`ToolCallRequest.version`、`ToolCatalog.get(name, version)` 的第二参、`ToolCatalog.tombstone`；`PluginManifest.version`、`ScenarioPack.version`、`InstalledPlugin.version`、`InstalledPack.version`；`PackNeeds.executors`、`PackTool.optional`；`McpToolSpec.shapeFingerprint`、`fingerprintShape`；`permissionUnion` 返回 `PermissionSummary`（多 `contributedTools`）；`PackRoster.plannedBy` 可能为 `undefined` |
| #168 | `PermissionMode`、`expandPermissionMode`、`PosturePreset`、`PosturePresetName`、`expandPosturePreset`、`ApprovalPosture`、`isPlanPosture`（experimental）、`assertModeAvailable` → `readAgentMode`；`createRuntime({ posturePreset, permissionMode })` → `createRuntime({ approvalPolicy })`；`Posture.approval` / `PostureInput.approval` 删除（`Posture` 只剩 `{ sandbox, network }`）；`ToolRegistration.gate` → `subjectOf?(args)`；`ToolRunner.ownedTools` / `asksUser` 删除 |
| #170 | `@prologue/sdk/node`：`verifyNodeStorageContents`、`NodeStorageVerificationOptions`（离线取证删除，无替代）；`NodeRecoveryCloseFailure`（`close()` 幂等，失败是普通 `STORAGE_*` 错误）；`createHeadlessHost` / `HeadlessHost` / `HeadlessHostOptions` → `createNodeHost({ detached: true, allowedRoots, envCredentials, env })`，`credentialRefs` → `NodeHost.envCredentials`（引用或 `"missing"`）。`NodeHostOptions.memoryStorageFormat`、`exclusiveOwner` 删除；`memoryObservationCache` → `observationCache`；`NodeRecoveryInspectionInput` / `NodeRecoveryMaintenanceInput` 的 `memoryStorageFormat` 删除（已被 #199 取代：这两个类型整个删除）。`HostStorage.mountMemory`、`ScopedStorage.mountMemory()` 删除；`HostStorage.discard` 不再收 `syncDirectory`。`NodeRecoveryMaintenance.purgeMemory` 返回 `{ storageFiles }` → `{ status: "purged" \| "already-absent" }`（已被 #199 取代：`NodeRecoveryMaintenance` 整个删除，改用 `runtime.memory.purge`） |
| #174 | `MAX_REQUEST_BYTES`；`PROBE_MAX_TOKENS` → `DEFAULT_PROBE_MAX_TOKENS`（16）；自带的 `SpeechAdapter` 删 `maxCharsPerCall`、`ImageAdapter` 删 `maxPerCall`；`assertSpeechRequest(request)` 只收一个参数（已被 #199 取代：`assertSpeechRequest` 不再导出）；`TranscriptAdapter.readOutcome(body)` 只收正文；`createSpeechSurface` 的依赖 `host` 改为 `responses` + `maxAudioBytes` |
| #175 | `CompactionInvariants.systemToolNames`（删掉这个字段即可，不用换成别的） |
| #176 | `QueryCursor.fingerprint`；`QueryFailure` 去掉 `"row-limit"` / `"byte-limit"`；`artifacts.promote(ref, authorized)` → `promote(ref)`（幂等）；`readQueryBlock(deps)` 只收 `{ store }` |
| #177 | `ELICIT_LIMITS`；`McpAuthPort.awaitLoopbackCallback` → `listenLoopbackCallback`（返回 `{ redirectUri, callback, close }`），并新增 `randomToken()`、`sha256Base64Url()`；`McpAuthStore.authorize` 入参改为 `{ request, tokenEndpoint, open, callbackTimeoutMs }`；`McpAuthStore.logout(connectionId, ref?)`（进程重启后要带上当初存下的 `holding.ref`，否则报 `MCP_AUTH_FAILED`）；`ElicitReply.content` 的值可能是 number / boolean；`elicitReplyFrom` 第二个参数为 `ElicitPick[]`；`HttpServerSpec.onElicit(request, { signal })` |
| #162 | `CharacterState`、`CharacterRegistry.publish`、`MAX_SKILL_BODY_CHARS`（改为可配 `maxBodyChars?`）、`assertIndexFrozen`、`assertPinnedSource` → `assertSkillSource`（已被 #199 取代：`assertSkillSource` 也不再导出）；`freeze` / `prepareHandoff` 不再收 `knownTools`；Skill / Character 及其引用上的 `version`，角色的 `state` / `memoryPolicy`，Skill 的 `autoSelectable` / `shape` / `fingerprint` / `forAutoSelection`；`SkillResource.kind` 改为任意字符串；`persona` 改为可选 |

### 删除或改名的错误码

App 若按错误码分支，要改：

| PR | 错误码 |
|---|---|
| #152 | `CLAIM_NOT_REENTRANT`、`INTERVENTION_*`（3 个）、`COLLABORATION_*`（2 个）、`PLUGIN_CATALOG_INVALID`、`REFINE_*`（2 个） |
| #153 | `DELIVERY_BODY_UNSAFE`、`CONTEXT_INBOUND_HELD`、`CONTEXT_RULE_CONFLICT` |
| #154 | `AGENT_INPUT_REF_REJECTED` |
| #155 | `AGENT_LEAVE_PLAN_STALE` |
| #161 | `MCP_SHAPE_DRIFTED` |
| #166 | `MEMORY_PROMOTION_RECORD_PENDING` |
| #168 | `POSTURE_COMBINATION_INVALID`（`neverPrompt` 现在可以配在可写沙箱上） |
| #174 | `MODEL_REQUEST_TOO_LARGE`（请求体不再本机卡 4 MiB；对方回 413 时走压缩再续） |
| #176 | `APPDATA_PAGE_STALE`、`APPDATA_SHAPE_STALE` |
| #162 | `SKILL_VERSION_REQUIRED`、`SKILL_PERMISSION_ESCALATION`、`SKILL_DISCOVERY_INVALID`、`SKILL_SCAN_REJECTED`、`CHARACTER_ESCALATION`、`CHARACTER_BINDING_UNAVAILABLE`；`SKILL_SOURCE_NOT_PINNED` → `SKILL_SOURCE_INVALID` |

### 新增的必填参数

- **#162**：`createGitSkillFetcher({ …, egress: { loopback?, resolveHost } })`，并导出 `GitEgress`。
  - `loopback` 传给 Host 的那个 `network.loopback` 开关。
  - `resolveHost` 传 Host 用的那份域名解析（Node 上就是系统 DNS）。

### 改了取值或形状的类型（效应 5 档，#168）

- `EffectKind`：`safe-read | mutate-local | mutate-external | user-visible | unknown` → `read | local_write | exec | external_send | destructive`（和 Work 的 `EffectClass` 一致）。认不得的值（含旧名字）按 `external_send` 算（#172 起旧名字不再映射）。
- `RuleEffect`：`hard-deny | deny | approved | ask | allow` → `deny | allow | ask`；`PolicyRule` 新增 `floor?: true`（原 `hard-deny`）和 `standing?: true`（原 `approved`）。认不得的结论（含旧的 `hard-deny` / `approved`）按 `deny` 算（#172 起不再映射）。
- `PolicyDecision.reason`：删 `default-deny` / `unknown-kind` / `posture-never-denies`，新增 `scope-default` / `tier-default` / `external-default`；新增 `via?: "scope_default" | "tier_default" | "persistent_grant"`。落盘的旧理由认不得，按损坏处理（#172 起不再映射）。
- `AgentMode`：`plan | build | ask | debug` → `read-only | build`；`KNOWN_MODE_NAMES` 为 `["read-only", "plan", "build"]`（`plan` 是别名）。退役的 `ask` / `debug` 报 `AGENT_MODE_UNKNOWN`（#172）。
- `createMutator({ mode })` 收 `"read-only" | "plan" | "build"`，不给是 `read-only`。
- `dryRun(rules, target, posture, approval?)` 多一个可选参数；`PolicySnapshot` 多 `approval`。
- 插件清单 / 场景包 `rules[].effect` 为 `deny | ask` + `floor?`；旧的 `"hard-deny"` 报 `PLUGIN_MANIFEST_INVALID` / `SCENARIO_PACK_INVALID`（#172）。

### 权限口第二刀的形状变化（#178）

- `PermissionTarget` 路径那一种的 `rootId` 改为可缺省：没有根时没有这个字段，不再是空串。
- `EffectChain` 新增 `stopOnRevoke(ref, stop)`；`AuditKind` 新增 `"permission-revoke-failed"`。

### 权限口带来的形状变化（#173）

- `DecisionVia` 新增 `"action_as_grant"`，现为 `action_as_grant | persistent_grant | scope_default | tier_default`。Work 对 `via` 做穷举 switch 的地方要补一支。
- `AuditKind` 新增 `"permission-check-failed"`、`"permission-record-failed"`。

### 旧词汇不再读回（#172，零迁移）

0.1.0-rc 之前的写法不再映射。Work 换包时把下面这些改成现在的取值：
- **模式名**：`mode: "ask"` 改为 `build`，并把 Runtime 的 `approvalPolicy.tier` 设成 `ask-all`；`mode: "debug"` 改为 `read-only`。原样传旧名会报 `AGENT_MODE_UNKNOWN`。
- **规则 `effect`**：`"hard-deny"` 改为 `effect: "deny", floor: true`；`"approved"` 改为 `effect: "allow", standing: true`。旧值不再报错，而是按最严的 `deny` 算（不带地板、不算人批过），所以记住的批准会失效、硬地板会变成普通拒绝。插件清单、场景包里写旧的 `"hard-deny"` 直接被拒。
- **`EffectKind`**：`safe-read` → `read`，`mutate-local` → `local_write`，`mutate-external` / `user-visible` / `unknown` → `external_send`（或按真实副作用选 `exec` / `destructive`）。认不得的值一律按 `external_send` 算：读会被当成往外送去问。
- **导出**：删 `ReadMode`；`readAgentMode(name)` 直接返回 `AgentMode`；删 `ModeLimits.approvalTier`。

### 各刀分片里的必须改（#180 起，收口时并入）

> **早期条目有的已被后续刀取代，以最后一刀为准。** 上面 #152–#179 各条照当时写下，后来又被改动的已在原条后注明「（已被 #xxx 取代：…）」；B / D 节同样处理。照着改时，以注明的那一刀为准。

下面逐刀列出各分片 A 节里的全部条目。A 节为「无」的分片（agent-loop-defaults、assembly-config、behaviour-tail、effect-policy-items、host-contract-c、model-session-tree、official-defaults、recovery-isolation、streaming-append、subagent-recovery、taskboard-schedule、ui-control-testing、workspace-relax）不再列。逐字示例与上下文见各分片。

**#180 [rootref](./slimming-batch-113-work-swap/rootref.md)**
- 删除导出 `APP_MODE_SYSTEM_TOOLS`、`APP_MODE_SURFACE_TOOLS`（用它们做 UI 或校验的，改用自己的 `toolNames`）。
- `startAgentRun` 删除 `workspace`：`"app"` / `"none"` 改为不传 `rootRef`，`"required"` 改为直接传 `rootRef`。`FrozenStart` 与 `freezeStart` 入参同样删 `workspace`。
- `assembleAgentContext`（`context-pack` 槽）删除 `workspace: "none"`，改为不给 `reader` / `workingDirectory`。

**#181 [session-relax](./slimming-batch-113-work-swap/session-relax.md)**
- `MAX_OBJECTIVE_CHARS`、`MAX_OBJECTIVE_CONDITIONS`（experimental）→ `DEFAULT_OBJECTIVE_LIMITS`（`{ maxChars: 500, maxConditions: 8 }`）与类型 `ObjectiveLimits`；上限改走 `config.session.maxObjectiveChars` / `maxObjectiveConditions`。
- `SessionExport.digest` 删除：导出不再写、导入不再核（旧包上的当认不得的键忽略）。
- `RunCompletion`（`collectRun` 的返回）改成联合：收集到上限时是 `{ ref, text, reportedModels, usage, truncated: true }`，`state` / `terminal` 为 `undefined`。
- `RewindPlan` 多一个必有字段 `scope`（自己拼的要补）；`sessions.previewRewind` 入参改为联合（`scope: "conversation-only"` 时 `rootRef` 可省），`sessions.rewind` 的 `rootRef` 改为可选；`planRewind` / `applyRewind` 的 `workspace` 改为可选（有检查点时仍须给）。

**#182 [hooks-relax](./slimming-batch-113-work-swap/hooks-relax.md)**
- 删除导出 `CARD_KINDS`；删除错误码 `CARD_KIND_UNKNOWN`（卡片类型开放）。
- `assertFixtureUsable(fixture, { allowRecorded })` → `assertFixtureUsable(fixture)`。
- 自己实现 `HookBus` 的：`register` 多一个可选 `options?: HookRegisterOptions`；自己实现 `EventSubscription` 的：多一个必填 `ready: Promise<void>`。
- `AuditKind` 多了 `model-activity`、`waiting`、`control`、`subagent`、`context`、`inbound-flagged`、`run-tripped`。

**#183 [memory-authorize](./slimming-batch-113-work-swap/memory-authorize.md)**
- 删除导出 `MemoryRecallAuthorizationRequest`、`MemoryRecallGrant`、`MemoryManagementAuthorizationRequest`、`MemoryManagementGrant`、`MemoryAdoptionAuthorizationRequest`、`MemoryPurgeInspection`、`MemoryPurgeInspectionAuthorizationRequest`。
- `MemoryAuthority` 的 8 个回调合成一个 `authorize(request) → Promise<{ allowed, revoked? }>`：`authorizeRecall` / `authorizeManagement` / `authorizeAdoption` / `authorizePurgeInspection` 并进它、按 `operation` 区分；`assertCurrent` / `assertPurgeInspectionCurrent` 改为在决定里返回 `revoked: AbortSignal`；`authorizeEach`、`readInput` 删除。
- `MemoryAuthorizationRequest` 改为 `{ appId, action, operation, origin, context, scopes, refs?, purgeSelection? }`（`origin`：`"model" | "app" | "policy"`），不再带正文、分类、证据、来源和 `readMode`。
- `MemoryPage.scanned` 收窄为 `number`，`MemoryPage.stopped` 与 `RecallResult.stopped` 去掉 `"unknown"`，`MemoryPage.cost` 改为 `Readonly<MemoryScanCost>`。

**#184 [subagent-inherit](./slimming-batch-113-work-swap/subagent-inherit.md)**
- 删除导出 `assertNoImplicitInheritance`；删除错误码 `DELIVERY_SCOPE_REQUIRED`。
- `SubagentRequest.tools` 变为可选（`undefined` 意思是承接父亲的全部）。
- `CacheSafeForkPlan.network.web` 从 `false` 改为 `boolean`；`CacheSafeForkInput.sharedPrefix[].role` 从 `"user"` 改为 `"user" | "assistant"`。
- `SubagentEnvelope` 多了可选 `memory?: SubagentMemoryRecipe`。

**#188 [memory-single-table](./slimming-batch-113-work-swap/memory-single-table.md)**
- `MemoryEntry` → `MemoryRecord`（所有返回记忆条目的入口），新增必有 `status: MemoryStatus`（`"candidate" | "active" | "disabled"`）；`MemoryRecord` 去掉 `paused`，停用只有 `disabled`；`MemoryStore.pause` 删除（改用 `disable`）；`MemoryManagementFilter.states` 取 `MemoryStatus[]`；批量 `kind: "pause"` 删除；`MemoryRevision` 删 `paused`、加 `status`；`ExportedMemoryState` 删 `"paused"`。
- 删除导出 `ScopedCandidate`、`StoredCandidate`、`CandidateRowStore`；候选引用改为 `ExactRef<"memory">`，`accept` / `promote` 返回同一 ref（版本 +1、`status: "active"`）。
- `CandidateBox` 删 `hydrate`、`discard`、`expire`、`purge`（改用 `memory.hydrate` / `memory.remove` / `memory.purge`）；`get` / `list` 只返回待定候选；`propose` / `accept` / `promote` / `settleInto` 返回 `MemoryRecord`。
- `MemoryScopeScanInput.kind`、`MemorySessionPurgePreviewInput.kind` 删除；`MemoryPurgePreviewItem` 去掉 `kind`、`state` 取 `"candidate" | "active" | "disabled" | "tombstoned"`、`sources` 只在有持久来源身份时出现；`MemoryAccessTarget` 的 `paused?` / `disabled?` 改为 `status`。
- `MEMORY_ROW_SHAPE` 1 → 2；`MemoryRowStore` 新增可选 `putBatch`（自带 `store` 不实现时 `settleInto` 报 `RUNTIME_MODULE_UNAVAILABLE`）；存储 kind `memory-candidates` 删除，旧格式不迁移。

**#190 [tool-timeouts](./slimming-batch-113-work-swap/tool-timeouts.md)**
- `bounded-script` 从 `SYSTEM_TOOL_NAMES` / `SystemToolName` 删除：Work 的工具目录、角色档案、授权名单、场景包里都要删掉这个名字（留着只会被滤掉并记 `tool-names-ignored`）。
- `AuditKind` 多了 `tool-timeout-clamped`；自己实现 `ResolvedConfig` 的：`tool` 多一个必填 `quickTimeoutMs: number`。

**#191 [host-keychain-strict](./slimming-batch-113-work-swap/host-keychain-strict.md)**
- 只涉及 Rust crate `prologue-host-tauri` 的 `testing` 模块（集成测试用，不是公开 API），Work 不需要改代码：`testing` 只在 `testing` 特性下有；测试凭据写到 `prologue.test.credential`；`Storage::new` 不再公开，测试只能经 `Storage::with_key_id`（落在 `prologue.test.storage`）。

**#192 [runtime-function](./slimming-batch-113-work-swap/runtime-function.md)**
- **用 `runtime.idempotent` 包命令、靠抛错表示结果未知的，必须改抛 `outcomeUnknown(message)`**，否则键会被放开、同键再来会重跑。
- `createRuntime` 删除入参 `disable`；删除错误码 `RUNTIME_HARD_BOUNDARY_LOCKED`。
- `SLOT_NAMES` / `SlotName` 去掉 `"host"`（`runtime.assembly.slots.host` 没了）；删除 `ASSEMBLED_ONLY_SLOTS`、`AssembledOnlySlot`；`HARD_BOUNDARIES` 去掉 `"system-tool-atoms"`。
- 删除 `runtime.inspectFunction`、`FunctionEngine.inspect`、`FunctionPhase`；`FunctionAttempt` 去掉 `phase`、`deadlineAtMs`，`receipt` 必有；查结果改用 `runtime.replayFunction(key)`。
- `FunctionRunInput.idempotencyKey`、`FunctionReceipt.idempotencyKey` 变为可选；`createFunctionEngine` 删除依赖 `now`。
- `runtime.idempotent` 不再接受命令名 `agent-start`（报 `RUNTIME_OPTIONS_INVALID`）。

**#193 [host-contract-a](./slimming-batch-113-work-swap/host-contract-a.md)**
- `ModelAuthScheme` 多了 `"none"`：对 adapter 的 `authScheme` 穷举 `switch` 的补一支。
- Host 协议 `1.0` → `2.0`（`HOST_PROTOCOL_MAJOR`）：自己写死 `major: 1` 的改成读这个常量。
- Tauri（示例 App）：Rust 侧删 `HostGrants` / `init_with_grants`，能力档改为构建期推出（`build.rs` 调 `emit_host_grants()`，入口用 `init!()` 或 `init_granted(&[...])`）；`testing::init()` / `init_granted(tiers)` 同步；Tauri 线协议 `model_network_prepare` 收 `ModelNetworkPrepareRequest`、正文与读回字节为 base64、`network_allow` 多必填 `hook`；契约 crate 删 `HandshakeRequest` / `CredentialWriteRequest`。

**#194 [composition-misc](./slimming-batch-113-work-swap/composition-misc.md)**
- `AuditKind` 多了 `hook-detached-failed` 与 `effect-reconciled`。
- 自己实现 `SubagentRegistry` 的：`claim` 第一个参数删 `onParentUncertain`，接口删 `notifyUncertainAncestors`。
- 自己实现 `Session.startRun` 的：`options` 多可选 `onCarried?: (taken) => void`。

**#195 [agent-args](./slimming-batch-113-work-swap/agent-args.md)**
- 删除导出 `MAX_TODO_ITEMS`（根入口）、`MAX_TODO_CHARS`（experimental）→ `DEFAULT_TODO_LIMITS`（`{ maxItems: 100, maxChars: 1000 }`）与 `TodoLimits` / `TodoTrim`，上限归 `config.agent.todo`。
- 删除错误码 `MODEL_TOOL_NOT_DECLARED`、`AGENT_STEER_NOT_FOUND`、`AGENT_STEER_ALREADY_APPLIED`；新增 `GUARDRAIL_NOT_FOUND`（开始输入点了没装的护栏，原来是 `AGENT_START_WIDENS_ACCESS`）。
- `model-response-repair` 的 `reason` 去掉 `"tool-not-declared"`。
- `AgentControl.withdrawSteer` 返回 `Promise<SteerWithdrawal>`；`AgentControl.sleep` 返回的 `SleepReceipt` 多 `ms`；`TodoList.replace` 返回 `TodoTrim`。
- `AgentStartInput.mount.sources` / `mount.artifacts` 可为 `"all"`；`freezeStart` 入参 `defaultMode` → `planFirst?: boolean`、`available` 多可选 `searchableSources`、不给 `start.idempotencyKey` 报 `AGENT_START_INVALID`。
- `SystemToolInput.surfaces` 多可选 `limits`；`handOff` 窄口结果多 `unchanged?: true`；`sleep` 窄口结果多 `ms`。
- `runtime.findAgentStart("")` 报 `AGENT_START_INVALID`。
- `StartRunInput.credentialRef` 与 `runtime.probeModel({ credentialRef })` 变为可选。

**#197 [host-contract-b](./slimming-batch-113-work-swap/host-contract-b.md)**
- 当时线协议为 `3.0`。本次候选为 `4.0`，原生壳与 SDK 成对升级。自定义 Host 完成新合同后握手报 `protocol.major: 4`。
- 命令型钩子的事件正文改从 stdin 读（不再追加成最后一个参数）。
- `openMcpStdio` / `stdioHandshake` 入参去掉 `sleep`；`McpStdioDiagnostic.reason` 只剩 `"proxy-userinfo"`。
- 自己包 Host 并转发的：`readInteractive` 递 `waitMs`；`runCommand` / `startBackgroundCommand` / `openInteractive` 递 `stdin`、`envWithoutUserinfo`。
- Tauri（示例 App）：`init()` / `init_granted` / `init!()` 返回 `HostPlugin<R>`；`Processes` 的 `run_command` / `start_background` 末尾多 `&SpawnOptions`、`open_interactive` 末尾多 `env_without_userinfo`、交互读改为 `read_interactive(id, cursor, wait_ms)`；`clamp_process_output_window` 收 `Option<f64>`。

**#199 [errors-exports](./slimming-batch-113-work-swap/errors-exports.md)**（最后一个改 Work 接口的 PR）
- 错误码零增删改名（258 个，按码穷举的 `switch` 不用动）。
- `@prologue/sdk/node` 删除离线取证句柄：`openNodeRecoveryInspection`、`openNodeRecoveryMaintenance`、`NodeRecoveryInspection`、`NodeRecoveryInspectionInput`、`NodeRecoveryMaintenance`、`NodeRecoveryMaintenanceInput`、`SessionWaitInspectionInput`、`SessionWaitPage`。替代见分片 A2（按原 `PurgePreview` 调 `sessions.purge`、按同一 `operationId` 调 `memory.purge`，都要先起 Runtime）。
- `@prologue/sdk` 删除 17 个 `assert*` 守卫与 12 个常量；`@prologue/sdk/experimental` 删除 8 个（完整名单见分片 A3 / A4）。
- 形状变化：`MemoryRecord.disabled.reason`（及 `MemoryRevision`、`ExportedMemoryState` 停用分支、批量 `disable`）变为可选；`MemoryStore.disable` 的 `reason` 可为 `undefined`；`DispatchProof` `known-not-happened` 的 `why` 变为可选。

**#203 [resource-source](./slimming-batch-113-work-swap/resource-source.md)**（#199 之后的接口例外，只放宽）
- `ResourceDeclaration.byteLength`（`stage` / `stageDerived` 的入参）从 `number` 改为可选：不给就是流式暂存，发布时按实际写入记长度。消费 App 里把它当 `number` 读的地方要处理 `undefined`：上限判断时拒绝或改为逐笔写时判，**不能当 0**；不能按它预分配缓冲区；累加时标为长度未知。`ResourceHandle.byteLength`（含 `inspect()` 的返回）及其余带 `byteLength` 的公开类型仍为 `number`，必有值。逐个类型的核对见 [resource-source A1](./slimming-batch-113-work-swap/resource-source.md#a1-bytelength-变成可选的那一处以及没变的那些)。

**#204 [tool-concurrency](./slimming-batch-113-work-swap/tool-concurrency.md)**（#199 之后唯一的接口例外，统筹已批准）
- 类型放宽（只增值）：模型消息 `tool-result` 上的 `image.mediaType` 从 `"image/png"` 放宽为 `"image/png" | "image/jpeg" | "image/webp"`。对它穷举判断、或赋给只收 `"image/png"` 的变量的代码要多收两个值。
- 测试断言要跟着改（不改产品代码）：超长观察现在留开头和结尾、中间一行写省略了几行几字节，断言「观察里**没有**输出末尾」的测试会变红。逐字格式见分片 A 节。

**任务板重构 T1 [taskboard-one-board](./slimming-batch-113-work-swap/taskboard-one-board.md)**
- `runtime.boards.admit` 删除，改成 `open({ key, keepFinished? })` 再 `add({ ref, expectedVersion, nodes })`；`addNode({ node })` 改成 `add({ nodes: [node] })`。
- 删除类型 `BoardProposal`、字段 `TaskBoard.terminal`、`assignedTo` 返回里的 `standing`；新增 `TaskBoard.key`。
- 计划器删除：`planGoals`、`planTasks`、`goalInputsFrom`（experimental），`DEFAULT_PLAN_LIMITS`、`GoalNodeProposal`、`GoalPlan`、`GoalTreeProposal`、`PlanLimits`。
- 删除错误码 `TASKBOARD_TERMINAL`。
- 模型工具 `board-plan` 去掉 `idempotencyKey`，加可选 `board`、`version`：往点名的板上加一组，不点名就加在这一跑绑的那张上。

**任务板重构 T2 [taskboard-run-board](./slimming-batch-113-work-swap/taskboard-run-board.md)**
- `runtime.boards` 上只给主流程用的 13 个方法删除（运行时就不在对象上）：`hydrate`、`beginAttempt`、`bindAttempt`、`settleAttempt`、`reserveAttempt`、`armWait`、`settleWait`、`claimContinuation`、`releaseContinuation`、`beginContinuation`、`resume`、`abandonResume`、`assertScope`。
- 公开的 `createTaskBoardStore` 删除：App 的板只经 `runtime.boards` 拿。
- **换包前置：任务板重构 T4 必须在换包前合入**（跨板规则 `createRuntime({ boardAccess })` 与一笔写都在 T4，见下）。

**任务板重构 T3b [taskboard-child-steps](./slimming-batch-113-work-swap/taskboard-child-steps.md)**
- App 复核派出的 `DispatchAdmission.parent.node` 变成可选：派出那一跑只绑板、没持步骤时没有它（孩子的步骤在板顶层）。读它的地方要处理没有的情况。
- 子任务承接父亲的 `board-plan` / `board-revise` / `board-open`（以前上游一律扣下）：Work 要孩子没有，就在角色工具集或派出名单里去掉。

**任务板重构 T3a [taskboard-binding-tiers](./slimming-batch-113-work-swap/taskboard-binding-tiers.md)**
- 模型的 `board-report` 只报这一跑持着的那一步：报别的步骤 `TASKBOARD_NOT_ASSIGNED`，没持步骤 `TASKBOARD_NOT_BOUND`。
- `collaboration` 可以只给 `board`：绑在板上、不持步骤，跑中途用新工具 `board-open` 接一步（同一时刻一步）。
- 新增放下失败的子步骤：模型 `board-revise change: "abandon"`，App `runtime.boards.abandon`；步骤上多 `abandoned?`。
- 系统工具闭集多 `board-open`；`runtime.boards` 多 `abandon`。

**任务板重构 T5 [taskboard-cell-rows](./slimming-batch-113-work-swap/taskboard-cell-rows.md)**
- `BoardChange` 新增 `{ type: "board-removed" }`：对板事件类型穷举判断的代码要收它。
- 板落盘改成板头一行加每一步一行，旧的整板一行格式不认、不迁移：换包前存下的板读回来时那一行删掉。

**任务板重构 T4 [taskboard-cross-board](./slimming-batch-113-work-swap/taskboard-cross-board.md)**
- 新错误码 `TASKBOARD_ACCESS_DENIED`（App 的板规则不许模型这一跑读或改那张板）。
- 「同在一张板上持步骤就互通」删了；要按项目隔开会话与板，给 `createRuntime({ boardAccess })`（原来拦板工具的工具前钩子改成这一个规则）。不给就是同一 Runtime 的板都可读可写。

**后台等待可省略截止时间（2026-12-10）**

Work 的等待视图应在 `HeldWait.deadlineMs` 有值时才输出 `deadline_at`。后台跟进调用 `waits.arm` 时可以直接省略期限。见[等待换包说明](./slimming-batch-113-work-swap/queue-background-waits.md)。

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

### 记忆（#166）

19. **授权请求带细粒度 `operation`。** `MemoryAuthorizationRequest` 除三值 `action` 外带 `operation: MemoryOperation`（`save`（有 `before` 时为编辑）/ `propose` / `accept` / `promote` / `read` / `manage-read` / `delete`）。删除从不被矩阵拦，只由 App authority 决定；要只拒删除，按 `operation === "delete"` 判断。`manual` 预设因 `write` 涵盖提议而允许 propose；`deniedActions: ["read"]` 同时关掉管理读。
20. **清除的不存在结果分清。** 只有调用方点名的 scope/owner 上保留了已清除墓碑才回 `already-absent`（成功）；点名身份上什么都没有回 `STORAGE_NOT_FOUND`；本 Runtime 已在别的 scope/owner 下见过这条时回 `MEMORY_SCOPE_DENIED`。不点名身份、条目已不在时仍幂等成功。
21. **半途决定的候选可直接删。**（已被 #188 取代：`CandidateBox` 的 `discard` / `expire` / `purge` 已删，改用 `memory.remove` / `memory.purge`，见 [memory-single-table](./slimming-batch-113-work-swap/memory-single-table.md)。）已占用但未完成接受/晋升的候选可直接 `discard` / `expire` / `purge`，在线/离线删除预览把它列为普通可清除项，不再报 `STORAGE_RECONCILE_REQUIRED`。旧的 `cancelled` 候选按 `discarded` 读出。
22. **关闭半途决定会封住正式目标。** 关闭前在这条候选自己的删除授权下封住该决定的正式目标，另一 Runtime 迟到的提交失败、不留正式条目：
    - 创建：目标地址留一条无正文墓碑（不带 `sessionRef`），迟到创建报 `MEMORY_NOT_ACCEPTED`。
    - 替换：未被动过的目标正文、元数据、`updatedAtMs` 不变，领域版本前进一版。仍持有旧版本的读者/编辑者下一次修改得到 `STORAGE_CONFLICT`；该条历史（含导出）多一条与当前相同的修订。
    - 已提交的正式条目保留，由 App 决定。
23. **策略晋升改为一次原子提交。** `decide` 返回 `"promote"` 后直接 `candidate → active`；`onPromoted` 只做事后通知，失败被忽略。推断或无来源候选能否晋升由 `decide` 判断。恢复一条已占用的策略晋升时，新提交前重跑已登记策略；被 hold/拒绝时占用释放回 pending（版本 +1），人仍可接受。未装配提炼器或晋升策略不再让建 Runtime 失败，只在调用时不可用；任何配置的预算（含 `budgetTokens`）都执行。
24. **形成逐条校验。** 一条坏草稿只把该槽报 `rejected`，合法兄弟照常落候选，整体为 `partial`；被拒草稿都是可见项，未声明的槽按位置记 `#<序号>` 作 `slotId`。`maxDrafts` 默认 3 → 16。来源按不同目标逐个解析，结果不一致即拒绝。
25. **召回与读取放宽。** 缺分类的正式条目按同配方 explicit/task 模式可读（不再要 `unclassifiedModes`）；关键词保留两字符技术词（上限 `config.memory.limits.maxKeywords`）；`scopes: []` 的召回回 `none`；子代理 Run 可读（不可写）祖先 Session 绑定的记忆。

### 插件、场景包与工具目录（#167）

26. **插件 / 场景包无版本（#167）。**
    - 只认非空 `id`（推荐 UUID），展示名可重名；`official` 只是展示标签。
    - 清单的 `permissions` 与其中每一栏都可省；贡献的工具、Skill 用到的工具、MCP 出网目标自动并进 `permissionUnion` 的摘要，不必再抄。
    - 场景包除 `id` 外都可省：不带舰队就没有角色，不给计划就是先计划、没有指定规划者。
    - 安装来源不再钉死提交、不分信任档；`digest` 可选，只在 App 给了时核。git 来源仍按 `assertSkillSource` 那条拒参数注入与会跑命令的传输（`PLUGIN_INSTALL_FAILED` / `SCENARIO_PACK_INVALID`，零取包）。
27. **拒什么（#167）。**
    - 插件 / 场景包贡献的工具占系统工具名一律拒（哪怕标成只读）。
    - 同一份清单或同一个包里同名贡献两次拒（零登记）。
    - 不同插件各贡献同名的非系统工具可以，都装得上；怎么区分归 App 的登记器。场景包贡献进 SDK 那本按名字登记的目录时，同名的第二个包会被拒，前一个原样保留。
    - 角色重名、规划者对不上、权限没抄贡献的工具不再拒。
28. **同一个 `id` 再来一次（#167）。**
    - 场景包：热重载，用最新声明原地更新目录，状态不变；任何一步失败整份放回旧登记。卸载把名字空出来（没有永久墓碑）。
    - 插件：重装平滑接上，启用着的按上次的执行器重新挂上；新清单启用不起来就放回旧版本，旧版本也挂不回去时报错里明说它现在停用着。
29. **执行器缺了只是那一样不可用（#167）**：建会话不再因缺执行器失败，调用那一样报 `TOOL_UNAVAILABLE`。
30. **一次 Run 的目录视野（#167）。**
    - 别的会话的包贡献的工具，这一跑看不见、也调不到。
    - 自己会话包里的工具用绑包那一刻的登记配自己的执行器；别的会话热重载同一个包不影响已绑的会话，要换就重新 `open(ref, { pack, executors })`。
31. **会话只落盘包身份（#167）。** 重启后 `sessions.open(ref)` 不带 `pack` 时，按 `packId` 问 `createRuntime({ packResolver })`；没给、回 `undefined`、交回的不是那一包或绑不上，会话照常打开但不带包，后两种记一笔审计 `pack-restore-failed`。
32. **工具目录两态、按名字认（#167）。** 同名改形状直接 `update`，`unregister` 后名字可再登记；持久授权按工具名，不因热重载或多一个可选参数作废。`find-tools` 按得分排序，不再要求每个词都命中。
33. **回放（#167）。**
    - `idempotent: true` 按参数回放；其余按 `idempotencyKey`，没给就按「这一跑 + 模型调用编号 + 工具调用编号」。
    - 一次 Run 之外建的调用器（`runtime.createToolInvoker()`）不推默认钥匙。
    - 只有叫到执行器之后的结局才记成回执；被拒、被取消、还在等人的不回放。
34. **MCP（#167）**：服务端已不再提供的工具调用前报 `TOOL_UNAVAILABLE`，零外发；目录登记没有版本号。

### 审批默认与界面（效应 5 档，#168）

35. **没有规则时不再一律拒绝**：读和本机写同域默认放行（`via: "scope_default"`），跑命令按审批档（默认 `ask-external` 下问，`auto` 下放），往外送和破坏默认问。地板（硬拒绝表、组织 / 项目拒绝）和显式拒绝照旧在前。
36. **闭集工具按真实副作用定级**：抓网页、联网搜索、转写、停命令、提问、编排壳（派子 Agent、跑脚本、调 Skill、接管、转向）、建会话 / 分叉、任务图几样、离开计划都归 `read`，不再弹审批；跑命令、`start-command`、`command-input`、`bounded-script`（已被 #190 取代：这个工具已从闭集删除）归 `exec`；MCP 工具归 `external_send`。抓网页、联网搜索、转写算读、不问，SSRF 地址闸与只读模式的出网开关照旧（用户 2026-11-29 裁决）。
37. **只读（计划）模式能跑只读命令**（`git status` / `git diff` / `git log` 等点名名单），文件仍不许改。名单不收 `env`；`node --version` 只认整条；git 查看命令拒 `--output*` / `--ext-diff` / `--textconv`，`git diff` / `log` / `show` 交给 Host 前补上 `--no-ext-diff --no-textconv`。
38. **交互进程**：开进程时那一次批准也盖住这一跑里往它 stdin 写的内容。
39. **界面操作按站点问一次**：点、打字、跳页、按键、拖动、菜单、切应用归 `external_send`，主体是那一家（origin / 应用身份）；批准并记住后同一家不再问，换一家照样问。悬停、滚动、等待归 `read`，不问。上传、收不回的动作（现为 `destructive`）、占位页（`about:blank`、`desktop:no-app`）上的批准只记那一个动作；整家的批准盖不住上传。收不回的动作批准并记住后，同一家以后同类的收不回动作不再问；只点批准、没记住的，每次照问（用户 2026-11-29 裁决）。跨源跳页按目的地判（没批过就问一次）。
40. **升级后的一次性重问**：旧版存下的界面批准是按动作记的、种类也变了，升级后各再问一次；记住后即按站点生效。

### 用户能感到的询问变化（效应 5 档）

- 少问：没有规则时，本机写文件不再被拒（同域默认放行）。
- 少问：读文件、抓网页、联网搜索、转写、停命令、提问、派子 Agent、跑脚本、调 Skill、接管、建会话 / 分叉、任务图、离开计划都不再弹审批。
- 少问：编排壳（脚本 / 配方 / 子 Agent）外层不再弹窗，里面每一步真正动手的各过一次门。
- 少问：同一网站 / 应用批准并记住一次后，之后的点击、打字、同源跳页不再问。
- 少问：交互进程开起来之后，往里写不再逐行问。
- 少问：只读模式下 `git status` / `diff` / `log` 等只读命令照跑。
- 多问：没有规则时，跑命令和往外送（MCP、上传、生成图片、朗读）会问一次，而不是直接被拒。
- 多问：跨源跳页按目的地问一次（目的地已批过则不问）。
- 多问：收不回的界面动作、上传各自单独批准；升级后旧的界面批准各再问一次。
- 不变：硬拒绝表、组织 / 项目地板、显式拒绝、出沙箱 / 额外授权的再问、`neverPrompt` 把询问变拒绝。

### 存储（#170）

41. **单一 SQLite 存储，旧存储不迁移。**
    - Node 与 Tauri 都是落盘位置下一个 `records.sqlite`（WAL），所有 kind 一张表。
    - 0.1.0-rc 之前的本机存储不迁移：旧的 `records/<kind>/<id>.json` 目录既不读也不动，文件原样留在盘上；新库照常建在旁边。
    - App 若要保留旧开发数据，需自己重建（Molis Work 的开发 Home 直接重建即可）。
42. **错误码的意思变了。**
    - `STORAGE_CONFLICT` 只表示版本冲突。
    - 锁等待超时、提交之前的失败都报 `STORAGE_UNAVAILABLE`：确定没写，可以再试。
    - 只有提交本身失败才报 `STORAGE_RECONCILE_REQUIRED`。
    - 磁盘满或配额用尽报 `STORAGE_QUOTA_EXCEEDED`。
    - 开库时只有 SQLite 认定的坏文件才报「库坏了」（`STORAGE_RECONCILE_REQUIRED`）；权限、路径问题报 `STORAGE_UNAVAILABLE`。
43. **坏行不拖垮整个 kind。**
    - 列表和批量观察跳过读不出的那一行，在 `damaged` 里点名，游标照常。
    - 精确 `get` 仍报 `STORAGE_RECONCILE_REQUIRED`；按版本 0 写可以覆盖它，`purge` 能删掉它。
44. **列表游标格式变了**：现在是 `~<id>`；升级前保存的游标报 `STORAGE_KEY_INVALID`，从头再列即可。
45. **恢复句柄**（已被 #199 取代：inspection / maintenance 句柄整个删除，见 [errors-exports](./slimming-batch-113-work-swap/errors-exports.md) A2）：
    - inspection 只读打开，盘上什么都不变（不建库、不建 `-wal`/`-shm`、不切日志模式）。
    - inspection / maintenance 打开时鉴权一次，之后每次调用只过 App 的同步 `assertCurrent` 与取消。
    - `purgeMemory`：已完成的清除（点名身份上留着已清除墓碑）答 `already-absent`；点名身份上什么都没有报 `STORAGE_NOT_FOUND`（与记忆一节的口径相同）。
46. **观察读**：Node Host 对所有 kind 都提供 `observations(kind)`。App 若自己包了 `host.storage.get` / `list` 做计数或注入，读路径可能已经不经过它们。

### 权限口（#173）

47. **挂了权限口，长期授权只存 App 一处。** 人「允许（长期有效）」后 SDK 调 `recordGrant`，交回的 `grantId` 记在这笔 Effect 上；`effects.remembered()` 不再含人记住的批准，Work 不要再从这里读来落盘。「仅允许本次」和只活一轮的批准留在 SDK 内存、不经 Port，审批结果 `PendingOutcome.lifespan` 写明 `permanent` / `once`，供 Work 进工作记录。
48. **求值顺序里 App 的回答各在其位。** 硬拒表与组织 / 项目地板永远在前，App 盖不过。App 的 `deny` 在显式拒绝那一档，`detail` 原样回到 `PolicyDecision.detail`（不落盘）。候选授权在「已有授权」那一档逐条用 SDK 的 `approvalCovers` 判，第一条盖得住的放行（带 `grantId` 和 `via`）；组织 / 项目要问的照样免不掉。App 的直接 `allow` 落在普通允许那一档，盖不住逃出沙箱、沙箱内点名多要和上传。回 `undefined` 与没挂一样。
49. **失败不放行。** `check` 抛错按「问」处理（`neverPrompt` 下即拒），记 `permission-check-failed`；`recordGrant` 失败时这一笔照做、下次再问，记 `permission-record-failed`。都不重试。

### 模型（#174）

50. **请求体积交给对方判。** 发送前不再卡 4 MiB；对方回 413 时当成「请求过大」，压缩一次再续（压缩次数有上限），不原样重发。花费仍由 token 预算与上下文窗口管。
51. **零参数工具调用不再被误判截断。** Anthropic 在块结束时就把 `{}` 发出；OpenAI 一侧等流结束再发，不再提前发空参数（并行调用的参数不会丢）。
52. **语音 / 转写 / 图片更宽容。** 转写分段缺时间时文本照常返回、分段为空；明确返回的空串按静音处理；图片 MIME 归一化（参数、大小写、`image/jpg`）；一次念多少字、一次出几张图由服务商决定；语音音频大小由 `config.resource.publish.maxBytes` 在 JS 一侧限住（Tauri 等不收 `maxResponseBytes` 的 Host 也能用）。错误只带闭集 `providerReason`，不带服务商原话；服务商答了之后再取消，用量照样记账。
53. **默认档只给支持它的协议。** 配置里的 `reasoningEffort` 默认值不再带给不支持的协议；流里的忙 / 限流错误带 `retryable: true`；按用途解析模型时跳过已停用的。
54. **探测更像真调用。** `probeModel` 的请求体由该协议的 adapter 组装，`max_tokens` 默认 16（`config.model.probeMaxTokens`）；探测成功会清掉之前记下的失败。Anthropic 默认 `max_tokens` 仍是 4096，可用 `config.model.maxOutputTokens` 改。

### Context（#175）

55. **压缩摘录宽容。** 摘录先逐字找，找不到再按空白归一找，存进去的永远是原记录里的原文；坏的那条跳过，好的照收；交了摘录却一条都对不上时整次拒绝，旧段不动。压缩不再要求摘要里写全系统工具名。
56. **压缩出处保留相对路径与中文名。** 绝对路径、`~`、盘符、`..` 和破坏格式的字符仍会让整条出处被省略。
57. **指令文件。** 按相对路径的整段后缀匹配（`.prologue/instructions.md` 不再误认 `src/instructions.md`）。默认上限 `MAX_INSTRUCTION_CHARS` 放宽到 100000，可用 `config.context.maxInstructionChars` 改。超过 Host 整份读上限的文件改读开头一段并留截断标记，不再悄悄消失。
58. **不再因小偏差报错。** 规则里一个坏的通配只跳过它自己（`skipped[].why` 写明）；Context 打包时认不出的 `zone` 按静态处理（开跑入口与协议线路仍拒，另一刀做）。续聊里的运行时事实只留 `{ kind, steerId }`，不再带 `note` 文字：Work 若解析过这段文字要删掉。

### 数据模块（#176）

59. **app-data。** 列表游标按键翻页，翻页中途写入不再报错（升级前保存的游标报 `STORAGE_KEY_INVALID`，从头再列即可）；旧形状的行可以直接按当前形状覆写；迁移器可以跳版本（`n → n+k`）。
60. **artifact。** 新增一步到位的 `update({ ref, title?, bodyRef?, expectedVersion? })`，保留上一版供回退；同一件 artifact 的改动串行执行，`expectedVersion` 对不上时零写入并报 `ARTIFACT_PREVIEW_STALE`。同名 `registerType` 再登记取新定义，不再报错。
61. **投递（delivery）。** 默认上限放宽（正文 16000 / 跳数 8 / 扇出 32 / TTL 24 小时 / 给人正文 64000），都可经 `config.delivery` 改；`maxHops` 仍是防环。排队中就能直接答复或完成；`cancel()` 幂等。终态信封仍全部保留。
62. **数据源。** 查询不再必须先 `inspect()`（`QueryRequest.fingerprint` 可选），已发布的查询结果在表结构变化后仍读得回；超行 / 超字节返回 `{ state: "completed", truncated: true }`，而不是失败；新增幂等的 `unregister(ref)`，之前准备好的改写零执行。改写报错时只有 Postgres SQLSTATE 22/23/42 与 MySQL 42 记为失败，其余（含 SQLite、MySQL 执行中的约束错）仍进对账；准备阶段的失败由驱动返回 `rejected`。

### MCP（#177）

63. **协议版本按集合协商。** 握手报 2025-11-25，接受 2025-06-18 / 2025-03-26 / 2024-11-05（HTTP 不收 2024-11-05）；集合外的报 `MCP_PROTOCOL_UNSUPPORTED`。
64. **只读请求不进对账。** 清单、`resources/read`、`prompts/get`、`ping` 超时或取消报普通的 `MCP_CALL_FAILED` / `CANCELLED`。`tools/call` 结果未知时默认仍进对账；只有 App 对那台服务器设了 `trustReadOnlyHint: true`，标了 `readOnlyHint` 的工具才按普通失败报（用户 2026-11-29 裁决：SDK 默认不信）。
65. **征求（elicitation）。** 支持文字、数、整数、是 / 否、枚举全题型；删掉 10 字段 / 20 选项 / 500 字的上限（等人账本自己的题数上限仍在，另一刀改成配置——已由 #213 改为 `config.tool.questionnaire`，见 [assembly-config](./slimming-batch-113-work-swap/assembly-config.md)）；JSON-RPC id 认字符串。HTTP 也能转发征求；在 Node Host 上等人答的那段不计入请求超时，`onElicit` 拿到取消信号，调用结束后迟到的答复不再送出。
66. **OAuth 与环境。** 先起回环端口再拼 `redirect_uri`（`:0` 可用）；令牌端点有超时、不跟重定向；`client_secret` 可选；登出幂等，并且只报 Host 确认过的销毁。MCP 子进程多拿到 `TMPDIR`、`USER`、`XDG_*`、代理变量（`SSH_AUTH_SOCK` 仍拦）；走缺省名单时，代理变量的值带账号密码的那一个不传，并经 `onDiagnostic` 报一条不含值的诊断；读不到进程环境的 Host（如 Tauri WebView）缺省名单里的代理变量一律不传；App 在服务器自己的 `envAllowlist` 里点名的照传。资源和提示清单自动分页，最多 `maxListPages` 页（默认 100），拉不完的在快照里标 `truncated`；资源内联阈值 32768 字。

### 权限口撤销（#178）

72. **撤销即停。** SDK 在 `createRuntime` 时订阅一次 `onRevoked`，`shutdown` 时退订，只有它触发撤销。撤某个 `grantId` 时：已批未派的改为拒绝，派出时零执行（派出前最后一刻还会再核一次）；正在执行的经所在那一跑的取消停下，迟到结果不改写终态；靠它起的后台命令与交互进程停掉；App 自己直接派出、不在任何一跑里的那一笔停不了，记一条 `permission-revoke-failed`。放宽、重启、撤别的授权都不中断任何东西。App 的缓存若仍交回已撤的那条候选，SDK 一侧也不认。
73. **`grantId` 随 Effect 落盘。** 重启后撤销照样命中；SDK 没在听时被撤的授权，重启后同一笔再准备会重新过门，不沿用旧的放行。
74. **身份与根在准备那一刻定在这一笔上。** 随这一笔落盘，之后 `check` / `recordGrant` 只认它。只有不带 `origin.run` 的提案用 Runtime 级身份；带 `origin.run` 但查不到登记的（含旧记录）不问 `check`、按「问」处理，「记住」只批一次。子代理的身份在派出时按孩子会话落盘，续跑、重启后的恢复都认它；找不到记录的孩子会话同样按「问」处理，绝不用 Runtime 级身份。没有 `rootId` 的路径不调 `recordGrant`，App 交回的候选也盖不住它。

### Host（#179）

67. **只读打开 `node_modules/` 与 `.git/HEAD`。** 写照旧拒；`.git` 其余（`config`、对象库）与 `.prologue` 连读也拒（`.prologue` 部分已被 #207 取代：按档位可读可写，见 [workspace-relax](./slimming-batch-113-work-swap/workspace-relax.md) B2）；在路径原样和真实路径上各核一次，符号链接绕不过去。桌面端列目录也能看到 `node_modules` / `.git`。
68. **读大文件。** `readBytes` 按调用方给的窗口分块读，摘要始终是整份文件的；读到打开时量出的大小为止（一直在追加的文件也读得完）。列目录不再截在 256 条，按名字排序返回全部。
69. **命令。** 仍不经 shell。环境只拦注入类变量（`LD_*`、`DYLD_*`、`NODE_OPTIONS`、`RUBYOPT`、`PERL5OPT`）、名字像密钥的变量和 `SSH_AUTH_SOCK`，`PYTHONPATH`、`AWS_REGION`、`GITHUB_REF` 等研发变量照传。`PATH` 只去掉 `.`、空项和相对项。可以直接跑根里的本地脚本（按真实路径；指向根外的符号链接、受保护目录、绝对路径拒）；根内可 `rm` / `rmdir` / `chmod`：每个路径参数都要在根内、不是根本身、不是受保护元数据，带 `..` 的一律拒，`chmod` 的模式按 GNU 规则认。`sudo`、`mkfs`、`dd`、`chown`、`shutdown`、`reboot` 等永远拒（按文件名认，改名或符号链接也拒）。主进程退出 1 秒后返回退出码并清掉同组残留；关闭交互会话后再读一次返回 `done: true`，读到之后记录才回收；长输出保留头尾、中间一行写明省略了多少字节。
70. **派出与网络。** 期限过了的派出许可也能正常收口（不再卡成 `unknown`）。web / mcp 通道可以 `GET`；Node Host 上 500 与 529 算「对方说重试」（Tauri 不变）。Tauri 握手里 `enterpriseNetwork.proxy` 如实报 `none`。
71. **其他。** 长路径的租约能正常拿到（文件名改为哈希）；`holdBytes` 接受能认出的各种媒体类型；日志批量写入短写时整批不给回执、半截尾部截回。

## C. 新增（可选）

- `EffectChain.endRun`、`PolicyRule.escalation?` / `grants?`、`InnerCallScope`、`QueueDeps.retry?`。
- `ProviderReason`、`ThinkingBudget`、`PrologueError.retryable?` / `providerReason?`。
- `NodeNetworkOptions.env?`、`RetryPolicy.maxUnansweredAttempts?`、`ModelNetworkInspect.unanswered?`。
- `RepeatKind`、`RepeatNoticeLimits`。
- `MemoryImportReceipt.unreadable`、`StoredEnvelope.contentDigest?`。
- `AuditKind "tool-names-ignored"`、`edit` 的 `replaceAll?`。
- `StructuredMode "auto"`、`strict?`、`JsonSchema` 索引签名、可选 `formatVersion`。
- `SkillReceipt.contentFingerprint`、Skill 安装结果 `warnings`、`maxBodyChars?`。
- 记忆（#166）：`MemoryOperation`、`MemoryAuthorizationRequest.operation`、`MemoryPromoted`、`MemoryPromotionPolicy.onPromoted?`、`MemoryPolicyLimits.maxKeywords`。
- 插件 / 场景包 / 工具（#167）：`createRuntime({ packResolver })`、`PackResolver`、`PackResolution`；`AuditKind "pack-restore-failed"`；`PermissionSummary.contributedTools`（贡献的工具及各自副作用种类，给安装征求同意用）；`PluginManifest.name?` / `official?`、`ScenarioPack.name?` / `official?` / `source?: PackageSource`；`PluginSource.digest?`。
- 效应 5 档（#168）：`ApprovalPolicy`、`ApprovalTier`、`ApprovalStance`、`resolveApprovalPolicy`、`Runtime.approval`；`DecisionVia`、`effectKindOf`；`readAgentMode`（#172 起直接返回 `AgentMode`）、`KnownModeName`；`ToolRegistration.subjectOf?`。
- Host 存储（#170）：`StorageListPage.damaged?`、`StorageObservation.damaged?`、观察分页结果的 `damaged?`、`RegistryScanPage.damaged?`；`NodeHostOptions.detached?` / `allowedRoots?` / `envCredentials?` / `env?` / `observationCache?`；`NodeHost.envCredentials`。
- Host（#179）：`createNodeHost({ network: { allowedPrivateHosts } })`，放行自建局域网服务：只在每个解析地址都在局域网段时才允许明文 HTTP，云元数据与链路本地地址点名也拒。
- 权限口（#173）：`createRuntime({ permissions: { port, identity, deriveIdentity? } })`、`startAgentRun({ identity? })`；类型 `PermissionPort`、`PermissionIdentity`、`PermissionTarget`、`PermissionCheck`、`PermissionAnswer`、`PermissionCandidate`、`PermissionCoverage`、`PermissionGrant`、`PermissionRevocation`、`RuntimePermissions`；`PolicyDecision.grantId?` / `detail?`、`Effect.grantId?`、`PendingOutcome.lifespan?`。
- 模型（#174）：`config.model.maxOutputTokens`、`config.model.probeMaxTokens`；转写 `responseFormat`（`TranscriptFormat`：`json` / `verbose_json`）；语音、转写、TypeSafe 支持 `auth: "none"`（本机无密钥）与 `signal`；导出 `SpeechTarget`。
- Context（#175）：`InstructionFile.truncated?`。
- 数据模块（#176）：`artifacts.update(...)`、`DataSourceRegistry.unregister(ref)`、查询结果的 `truncated?: true`；`config.delivery` 新默认值。
- MCP（#177）：服务器配置 `trustReadOnlyHint?`、`maxListPages?`、stdio 的 `onDiagnostic?`（`McpStdioDiagnostic`）；`McpToolSpec.readOnly?`；`McpSnapshot.truncated?`、`McpListName`；`@prologue/sdk/node` 的 `createNodeMcpAuthPort`（`clientSecretOf`、`requestTimeoutMs`）、`McpOAuthCredentialPort`、`NodeMcpAuthOptions`；`ElicitPick`、`ElicitPendingQuestion`。

## D. 注意事项

- **App 的 MCP guard 按方法白名单放行时（#177）**：HTTP 回给征求的那一笔请求的 method 是 `elicitation/create`，要加进白名单。
- **App 自带的工具执行器要自己听取消信号（#178）**：撤销或取消一跑时，SDK 停得掉自己的命令、网络和子任务；#194 起也会立刻通知 App 的 `runTool` 执行器：正在执行的那一下的 `abort` 立刻响、`signal` 一起交过去（[composition-misc](./slimming-batch-113-work-swap/composition-misc.md) B9，原来只在期限到时才知道）。SDK 不能替执行器停下，Work 的 `runTool` 仍要监听传进去的取消信号自行停下。
- **Host 行为变化后 Work 要改的断言（#179）**：
  - 断言 `closeDispatch` 过期报 `CREDENTIAL_USE_TOKEN_EXPIRED` 的地方：现在过期也能收口。
  - 依赖「只能跑裸名」「rm / chmod 一律拒」「PATH 去掉根内绝对项」的断言。
  - 对前台命令输出做精确全文比对的：要容忍中间那行省略说明。
  - 直接读 `<storageRoot>/intake/staged|published` 的：改成 `intake/<pid>-<随机>/…`。
- **权限口的几处边界（#173）。**
  - `scope` 与 `principal` 是 App 给的不透明值，SDK 原样带回；子代理 / 分叉用 `deriveIdentity`，不给就沿用父级身份。
  - 路径目标的 `rootId` 是这一跑授权根的 id；没有根时**没有这个字段**（#178 起不再给空串），Work 不要按空串建键（稳定 rootId 另一刀做）。
  - 数据源改写没有对应的目标种类：`check` 不会被问到，「记住」它退化为只批这一次，并记一条 `permission-record-failed`。
  - `onRevoked` 由 #178 接上，见 B 节「权限口撤销」。
- **`kernel.versionedKey` 刻意保留（#167）**：函数契约与目标仍带版本，还在用它拼 `id@version`；插件、场景包、Skill、角色、工具已不再用。
- **App 的登记器自己区分同名插件工具（#167）**：`DomainRegistrar.admit` 收到的 `BoundPlugin.manifest.id` 是任意非空字符串，App 若拿它当文件名或存储键，要自己编码或拒掉 `/`、`\`、`..`、NUL 与绝对路径。

- **本地 git 来源只收 App 自己给的路径（#162 及其后续）。**
  - 本地路径和 `file://` 由 git 直接读，不经 Host 路径闸。
  - 不要把目录列表、包声明或模型输出里的本地路径转手交进来。
  - 只想读授权根里的内容，用 `kind: "directory"`。
- **单字母 scp 主机（#165）**：`a:repo.git` 在非 Windows 上按主机 `a` 过地址闸；Windows 上按盘符当本地路径；判断不了平台时以 `NETWORK_TARGET_DENIED` 拒绝。要写本地路径，请用绝对路径或 `file://`。

### 换包前必读（收口时补，来自各刀分片）

- **只读且幂等的工具执行器可能被同时调用**（[tool-concurrency](./slimming-batch-113-work-swap/tool-concurrency.md) B1，#204）：同一轮里最多 `config.tool.maxParallel` 个（默认 4）同时跑。App 的执行器若不能并发，拿不准就先把 `config.tool.maxParallel` 设成 1（与改动前逐个跑逐字相同）。
- **登记为「读」、内部却可能做写的工具要改登记**（[effect-policy-items](./slimming-batch-113-work-swap/effect-policy-items.md) B9，#208）：App 登记为 `read` 的工具，如果内部可能做写、且结果可能不明（抛 `outcomeUnknown` / `EFFECT_RECONCILE_REQUIRED`），必须登记为非读。否则 Agent 循环和 `invokeAll` 把它当普通失败，模型可能重试，绕开对账。
- **流式文字不是已存的事实**（[streaming-append](./slimming-batch-113-work-swap/streaming-append.md) B1 / B2，#209）：文字先推给订阅者、后落盘。把 `text-delta` 拼起来当成已存结果的地方，要改成读边界事件，或用 `replay` / `readRunProgress`；崩溃或重连之后以回放为准。
- **跨 Runtime 读同一份存储时可能拿到可重试的 `STORAGE_UNAVAILABLE`**（[streaming-append](./slimming-batch-113-work-swap/streaming-append.md) D，#209）：另一个 Runtime 频繁并块时，读者偶尔撞上；再读一次即可。
- **`.prologue`、`.claude`、`.husky` 按档位可写**（[workspace-relax](./slimming-batch-113-work-swap/workspace-relax.md) B2 / B16，#207）：`.git` 与 `node_modules` 仍只读。SDK 之外信任这几个目录内容的工具（git 钩子、别的编码助手），会读到 Agent 改过的内容。
- **开跑不再替 App 拦对账**（[behaviour-tail](./slimming-batch-113-work-swap/behaviour-tail.md) D，#198）：靠「开跑被拒」提示对账或给排队项记 `reconcile-required` 的，改看 `effect-unknown` 事件或 `runtime.effects.readRecovery()`。
- **顶层不绑角色、给了记忆场景的 Run 默认开始读记忆**（[assistant-clone-memory](./slimming-batch-113-work-swap/assistant-clone-memory.md) B2）：要保持原来的「不读」，显式传 `memory.recall: false`。
- **续跑落在原来那一步上**（[continuation-on-board](./slimming-batch-113-work-swap/continuation-on-board.md) B6）：续跑那一跑的登记表终态要等交还落定，等 `settled` 事件，不要假设和 Run 终态同一拍。
- **一种板**（[taskboard-one-board](./slimming-batch-113-work-swap/taskboard-one-board.md) B3 / D）：父步骤要等底下的步骤都结束、没有失败才报得成成功；原来先报父步骤成功、再让孩子接着跑的流程要改顺序。
- 其余见各分片 D 节（按下面的索引逐个看）。

## 分片索引

#180 起每一刀一个分片。A 节已全部并入上面「各刀分片里的必须改」；下面一句话只点 B 节最要紧的变化，B / C / D 全文在分片里。

| 分片 | 刀 / PR | B 节最要紧的变化 |
|---|---|---|
| [rootref](./slimming-batch-113-work-swap/rootref.md) | `PS-08` / `OM-C01`，#180 | 不传 `rootRef` 就是没有工作区的一跑：只有工作区文件 / 命令工具不可用，其余能力照常。 |
| [session-relax](./slimming-batch-113-work-swap/session-relax.md) | R4-05，#181 | 归档会话可读可导出；`collectRun` 超限不杀 Run；导入不核摘要；数值上限夹紧不拒。 |
| [hooks-relax](./slimming-batch-113-work-swap/hooks-relax.md) | R4-17，#182 | 事后观测钩子默认不等、不挡；没写 `timeoutMs` 的钩子等 30 秒；卡片类型开放。 |
| [memory-authorize](./slimming-batch-113-work-swap/memory-authorize.md) | `OM-M03` / `OM-M01` / `OM-M05`，#183（含 #186 跟进） | 每次记忆操作只问 App 一次（单一 `authorize`）；模型来源只能读和提议；答复可带只收窄的 `restrictions`。 |
| [subagent-inherit](./slimming-batch-113-work-swap/subagent-inherit.md) | `XC-P01`–`08` 等，#184 | 子代理 / 分叉不给 `tools` 就承接父亲这一跑授权的全部工具、出网与挂载。 |
| [memory-single-table](./slimming-batch-113-work-swap/memory-single-table.md) | `PS-11` / `OM-M06`，#188 | 候选与正式记忆同一张表，`candidate → active` 是同一记录上的一次 CAS；模型仍不能自批。 |
| [host-contract-c](./slimming-batch-113-work-swap/host-contract-c.md) | `HP-30`，#189 | Tauri 凭据替换交回写入时的标签；写补丁 / 回退保留可执行位。 |
| [tool-timeouts](./slimming-batch-113-work-swap/tool-timeouts.md) | R4-03，#190 | 工具超时天花板 60 → 180 秒，系统工具分快慢两档；登记的超时高过天花板按天花板登记、不拒。 |
| [host-keychain-strict](./slimming-batch-113-work-swap/host-keychain-strict.md) | `HP-30` 跟进，#191 | Tauri 钥匙串只认当前格式，格式不对的报 `missing`。 |
| [runtime-function](./slimming-batch-113-work-swap/runtime-function.md) | R4-14，#192 | `runtime.idempotent` 回调抛普通错误时自动放开键（结果不明要抛 `outcomeUnknown`）；函数执行不再强制幂等键。 |
| [host-contract-a](./slimming-batch-113-work-swap/host-contract-a.md) | `HP-28` 等，#193 | 改图下载跟重定向（逐跳复验）；Tauri 侧本机模型可不带钥匙、出网字段补齐。 |
| [composition-misc](./slimming-batch-113-work-swap/composition-misc.md) | R4-13，#194 | 孩子结果未知不再连坐父 Run，改为整棵会话树停写、核销即恢复；取消时立刻通知 App 执行器。 |
| [agent-args](./slimming-batch-113-work-swap/agent-args.md) | R4-01，#195 | 开跑入参放宽（幂等键可选、点了用不了的 Skill 滤掉照跑）；控制面不再抛错；模型点了没摆出的工具名不杀整轮。 |
| [host-contract-b](./slimming-batch-113-work-swap/host-contract-b.md) | `PL-18` / `HP-27` / `HP-15`，#197 | 后台与交互进程输出改滑动窗口、不再有 64 KiB 终身上限；命令型钩子正文走 stdin；协议 3.0。 |
| [behaviour-tail](./slimming-batch-113-work-swap/behaviour-tail.md) | 行为尾巴，#198 | 会话树有未知写时同一会话照常开跑、只停写；模型的归档 / 分叉 / 等信只够得着同一作用域。 |
| [errors-exports](./slimming-batch-113-work-swap/errors-exports.md) | `PL-03` / `HP-32`，#199 | 停用原因可省、「已知没发生」不带理由也能收口；`runtime.idempotent` 认 `outcomeUnknown`。 |
| [model-session-tree](./slimming-batch-113-work-swap/model-session-tree.md) | 行为类，#200 | 模型建 / 分叉的会话挂进建它的那棵树：互相够得着，未知写停整棵树，重启后照旧。 |
| [agent-loop-defaults](./slimming-batch-113-work-swap/agent-loop-defaults.md) | R4-02，#201 | 提前压缩失败默认接着跑；默认 20 轮；护栏默认等 30 秒、取消不等它；长挂载资料分段。 |
| [resource-source](./slimming-batch-113-work-swap/resource-source.md) | R4-16，#203 | 批量吸入一份失败不连坐；原件撤掉派生照用；资料源有好块即就绪。 |
| [tool-concurrency](./slimming-batch-113-work-swap/tool-concurrency.md) | R4-04，#204 | 同一轮只读且幂等的调用并发（默认 4）；超长观察留头尾；窗口图认 PNG / JPEG / WebP。 |
| [ui-control-testing](./slimming-batch-113-work-swap/ui-control-testing.md) | R4-18，#205 | 观察缺省新鲜两分钟；超限 PNG 截图整张缩小；追踪参数不算换页。 |
| [taskboard-schedule](./slimming-batch-113-work-swap/taskboard-schedule.md) | R4-12b，#206 | 任务图上界读配置；说明超长截断；`retry` / `rewire` 收 `blocked` / `cancelled`；一步认领。 |
| [workspace-relax](./slimming-batch-113-work-swap/workspace-relax.md) | R4-08，#207 | 点名读不过忽略规则；`.prologue` / `.claude` / `.husky` 按档位可写；读窗与命令默认超时放宽。 |
| [effect-policy-items](./slimming-batch-113-work-swap/effect-policy-items.md) | R4-06，#208 | 问卷放宽（题 id、「其他」、选填可不答）；已知结果落盘失败不进对账；读不进对账。 |
| [streaming-append](./slimming-batch-113-work-swap/streaming-append.md) | R4-20，#209 | 流式文字先推后存、过程追加写块；模型调用默认超时 60 → 180 秒。 |
| [official-defaults](./slimming-batch-113-work-swap/official-defaults.md) | R4-19，#210 | 新增可选默认件（同模型压缩器、基础文本解析器、词表护栏）；另有一处对所有 `parseDocument` 都生效：截断不再切开代理对（B1）。 |
| [queue-background-waits](./slimming-batch-113-work-swap/queue-background-waits.md) | R4-12a，#211 | 取消队列任务真停、对账有出口；后台命令并发 4 → 16、等待输出 4 千 → 3.2 万字；等待也看 stderr。 |
| [subagent-recovery](./slimming-batch-113-work-swap/subagent-recovery.md) | R4-11，#212 | 重启后没有可靠终态的子任务收成失败，子树里没有未知写的不进对账；转向超长截断不拒。 |
| [assembly-config](./slimming-batch-113-work-swap/assembly-config.md) | R4-09，#213 | 数值配置写坏夹紧不拒装配；MCP 资料跨刷新可翻页；探活跟真调用一致（等对方回完才算通）。 |
| [recovery-isolation](./slimming-batch-113-work-swap/recovery-isolation.md) | R4-10，#214 | 一条坏的 Run / 效果 / 等待记录不再让整次读失败或整机拒跑，可见可清。 |
| [assistant-clone-memory](./slimming-batch-113-work-swap/assistant-clone-memory.md) | `A-04` 记忆部分，换包前补做 | 不带角色的子任务是助理分身，父亲读记忆就读（照抄配方，永不写）；顶层不绑角色、给了场景的 Run 也默认读。 |
| [taskboard-one-board](./slimming-batch-113-work-swap/taskboard-one-board.md) | 任务板重构 T1 | 只有一种板，没有终态：`open({ key })` + 整组 `add` 取代 `admit` / `addNode`；父步骤等底下的步骤；删 `TASKBOARD_TERMINAL`。 |
| [taskboard-run-board](./slimming-batch-113-work-swap/taskboard-run-board.md) | 任务板重构 T2 | `runtime.boards` 只剩 App 那一面，主流程的 13 个方法删；删公开的 `createTaskBoardStore`；T4 须在换包前合入。 |
| [taskboard-child-steps](./slimming-batch-113-work-swap/taskboard-child-steps.md) | 任务板重构 T3b | 只绑板的跑能派子任务（孩子在板顶层，权威根是板）；子任务承接板工具、只在自己那一步底下拆；子任务也有开场一行。 |
| [taskboard-binding-tiers](./slimming-batch-113-work-swap/taskboard-binding-tiers.md) | 任务板重构 T3a | `board-report` 报持着的那一步或它直接底下交回自己的一步；只绑板的跑、`board-open`；放下失败的子步骤（`abandon`）。 |
| [taskboard-cell-rows](./slimming-batch-113-work-swap/taskboard-cell-rows.md) | 任务板重构 T5 | 每一步单独一行、一批落盘；新增 `runtime.boards.remove(ref)`（板上还有在跑的拒）；重启时放回还没起跑的续跑。 |
| [taskboard-cross-board](./slimming-batch-113-work-swap/taskboard-cross-board.md) | 任务板重构 T4 | App 给 `boardAccess` 说模型谁能读改哪张板（App 的调用与删板不问）；会话凭板互通按规则、交接只在同一张板；跨板交办走 `board-plan`（带 `from`、可写会话负责人）、跨板等待按规则；派子任务与 `board-open` 放下的步骤和尝试一笔写。 |
| [continuation-on-board](./slimming-batch-113-work-swap/continuation-on-board.md) | G2，换包前补做 | 续跑在孩子原来那一步上开新尝试（新一代、绑板、`board-report` 能用）；做成了的只在续跑路上重开；整板终态拒。 |
| [hard-sensitive-export](./slimming-batch-113-work-swap/hard-sensitive-export.md) | 换包前补做 | 没有行为变化；新增导出 `hitsHardSensitive`，App 镜像的硬敏感名单与判据换包时改为从 `@prologue/sdk` 导入，样例路径表两边同判。 |
| [start-writes](./slimming-batch-113-work-swap/start-writes.md) | 任务板重构 T6 | 开跑解析一笔写成：写坏不留账、同键重来，不再卡 `pending`；同键并发的后到一方和先后重发一样回放起跑。孩子的权限身份后台落盘、不挡起跑；不读父亲的分叉不排父会话写队。公开类型不变。 |
| [memory-recipe-filter](./slimming-batch-113-work-swap/memory-recipe-filter.md) | 换包前补做（用户 2026-12-02） | 配方加只收窄的 namespace 范围单：开场三条召回路与 `memory.expand` 都按它筛，名单外的常驻引用静默拿不到，与 `pinned` 同给开跑即拒；孩子原样继承，续跑只能再收窄（否则 `SUBAGENT_ESCALATION`）；空名单一条都不读。A 线：manifest 声明换成名单放进 `memory.filter`，写入时按插件写 `meta.namespace` |
| [board-attribution](./slimming-batch-113-work-swap/board-attribution.md) | 换包前补做（用户 2026-12-02；#230 B3 提前一片） | 模型经板工具新增 / 改动 / 报告的格由引擎盖上 `{ run, modelCall }`（`addedIn` / `revisedIn` / 进展 `madeIn`），模型给不了；App 拿 `steer-read.callId` 对上 `modelCall` 就知道读到某条补充的那次回复改了哪几格；App 自己改动时 `revisedIn` 去掉 |
| [read-restriction-scopes](./slimming-batch-113-work-swap/read-restriction-scopes.md) | 换包前补做（用户 2026-12-02） | 读限制可带 `scopes`（`{ scope, owner }` 名单），只圈这些空间的条目；不带照旧作用于全部。一次跨个人与项目的召回（Run 开场）里两边各按各的限制。A 线：分空间的类别开关与使用方许可各自带上那个空间的 `scopes` |
| [mcp-tool-annotations](./slimming-batch-113-work-swap/mcp-tool-annotations.md) | 换包前补做（用户 2026-12-02） | 工具快照把对方标的 `readOnlyHint` / `destructiveHint` / `openWorldHint` 原样转给 App（`McpToolSpec.annotations`），SDK 不据此判断；`refreshMcp` 重新发现时补上漏传的 `trustReadOnlyHint`。A 线：W1-d 按服务自己的标注定效果，读 `annotations` |
| [sessions-reach](./slimming-batch-113-work-swap/sessions-reach.md) | 换包前补做（用户 2026-12-02） | App 给可达判定 `sessionsReach(发件, 收件)`：寄信够得着 = 同一棵会话树或它说可以，不再看板，没占格、没在跑的对话也收得到；抛错或说不可以就 `DELIVERY_SCOPE_REFUSED`、零入队；交接仍同一张板，归档 / 分叉不变；不给照旧。A 线：把 `prologue-messages.ts` 的「同项目、同人、非子任务」判据挪进这个判定 |
| [watched-step-kept](./slimming-batch-113-work-swap/watched-step-kept.md) | 换包前补做（用户 2026-12-03） | `keepFinished` 的板不裁还在等的等待以步骤条件盯着的已结束步骤，等待看得见它成功或被取消，不再「the step is gone」挂到期限；等待了结后下一次写照常裁。公开类型不变。A 线：删掉 `settleCell` 里的 `continueEarly` 绕法（`goOnAfter`） |
| [untrusted-cap](./slimming-batch-113-work-swap/untrusted-cap.md) | 换包前补做（用户 2026-12-03） | 去掉写死的 `MAX_UNTRUSTED_CHARS`：单条不可信内容上限由 App 在 `config.context.maxUntrustedChars` 声明，不声明不截；超了截断留痕并发 `context-truncated`。A 线：Runtime 传 `maxUntrustedChars: AGENT_TEXT_MATERIAL_CHARS`，删对常量的编译期核对 |
| [durable-off-pool](./slimming-batch-113-work-swap/durable-off-pool.md) | 换包前补做（统筹 2026-12-04） | 持久发布不再占 `maxTotalBytes`、改记 `storedBytes`（`publishedBytes` 只剩内存里的，含义变窄），存盘上限 `maxStoredBytes` 默认不设；清会话先撤掉自己名下的回执和审阅再删 Run 记录，fork 共用的跑留到最后一个持有者清掉，预览数把审阅也算上；新增一次清一批 `previewPurgeMany` / `purgeMany`；池满从 `RESOURCE_LIMIT_EXCEEDED` 分出独立的 `RESOURCE_CAPACITY_FULL`。 |

另有 [未做清单](./slimming-batch-113-work-swap/not-done.md)：各刀明确留给后续、没做的项，以及下一批接口窗口候选。
