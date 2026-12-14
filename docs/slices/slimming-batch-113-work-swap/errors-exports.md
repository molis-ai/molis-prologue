# 错误码与入口导出清理（113-7 `PL-03`、`HP-32`，含 `OM-M06` 余项与对账证明、幂等出口两件小事）

这是 113-7 里最后一刀改 App 可见接口的。下面 A 节是删除 / 改形状的完整清单，可直接对着改。

## A. 必须改

### A1. 错误码

- **没有删除、改名或新增任何错误码。** `PrologueErrorCode` 与本刀之前逐字相同（258 个）。逐码核过：每个码都还有 SDK 自己抛出或产出的位置（TS 侧，或 Tauri Host 的 Rust 侧，例如 `CREDENTIAL_WRITE_FAILED`），所以本刀没有可删的僵尸码。按码穷举的 `switch` 不用动。

### A2. `@prologue/sdk/node` 删除的导出（离线取证句柄）

- 函数：`openNodeRecoveryInspection`、`openNodeRecoveryMaintenance`。
- 类型：`NodeRecoveryInspection`、`NodeRecoveryInspectionInput`、`NodeRecoveryMaintenance`、`NodeRecoveryMaintenanceInput`、`SessionWaitInspectionInput`、`SessionWaitPage`。
- 替代：
  - 中断了的会话删除（删到一半、等待正文没删掉、进程崩在中途）：同一 Runtime 或重开后的 Runtime 用原来的 `PurgePreview` 再调 `runtime.sessions.purge(preview)`，按原决定续完；再调一次回同一张回执。
  - 记忆删除回执丢了（`STORAGE_RECONCILE_REQUIRED`）：重开 Runtime 后用同一 `operationId` 再调 `runtime.memory.purge(ref, options)`，只确认、不重做。目标已不在时：`options.identity` 点了名、而那个地址上什么都没有，报 `STORAGE_NOT_FOUND`；那里留着已清除的墓碑，或者没点名 identity，就按已经删完正常返回。
  - 会话删除之后，它留下的等待（例如删到一半的那几条）不会再被装回 Runtime，`runtime.waits.get/list` 也列不出来；`runtime.sessions.purge(preview)` 照样会把它们清掉。App 若要知道一条会话名下有哪些等待，要在调 `purge` 之前自己记下等待的 id（或自己的副本），不能在删除之后再查。
  - 原来维护句柄上 App 自有的那个存储 kind（`appStorageKind` 的 get / list / readSecure / commit）：改用正在运行的 Runtime 的 `runtime.store`。
  - 看会话、记忆是否还在：用 Runtime 自己的读口（`runtime.sessions.open`、`runtime.memory.get` 等）。不再有不启动 Runtime 的只读存储视图。
- 没有等价替代的一种用法：Runtime 还没起来时，对刚还原的存储目录离线核对并补删。现在的做法是先起 Runtime，再按原来的 `PurgePreview` 调 `runtime.sessions.purge`、按同一 `operationId` 调 `runtime.memory.purge`；这些决定（预览与 `operationId`）由 App 自己留着。
- 起 Runtime 之前不能再对存储目录做只读检视。依赖这一点的 App 要把检视挪到起 Runtime 之后。

### A3. `@prologue/sdk` 删除的导出

都是 SDK 在自己流程里调用的守卫，或者只做截断 / 夹紧、不会拒绝 App 输入的内部上限；它们在模块内部照旧生效，只是不再从包里拿得到。仍会因超限拒绝 App 输入的上限继续导出（见 D）。

- `assert*` 守卫（17 个）：`assertGlobIsUsable`、`assertIntentUnchanged`、`assertInvariantsHeld`、`assertLoopbackRedirect`、`assertMemoryMeta`、`assertPackageUsable`、`assertParamsSupported`、`assertPatternIsSafe`、`assertRecipeMayNotDispatch`、`assertRecipeShape`、`assertReportIsBounded`、`assertSchemaSupported`、`assertScope`、`assertSkillSource`、`assertSpeechRequest`、`assertStructuredSupported`、`assertSupports`。
- 常量（12 个）：`MAX_BOARD_PAGE`、`MAX_CARD_ITEMS`、`MAX_FIND`、`MAX_NOTIFY_REASON_CHARS`、`MAX_SUBSCRIBER_BUFFER`、`MAX_TAGS`、`MAX_TAG_CHARS`、`MAX_TITLE_CHARS`、`MAX_UNTRUSTED_CHARS`（2026-12-03 起整个常量删了，改由 App 声明，见 [untrusted-cap](./untrusted-cap.md)）、`MAX_USAGE_ENTRIES`、`PROBE_PROMPT`、`SESSION_SEARCH_MAX_EXCERPT_CHARS`。除了 `PROBE_PROMPT`（连通探测发的那句固定提示）之外，这些上限超了只会被截断、夹紧、整份转进引用或挤掉最旧的一条，不报错。

### A4. `@prologue/sdk/experimental` 删除的导出

- `assertSnapshotLive`、`HUNK_CONTEXT`、`MAX_CARD_PAYLOAD_CHARS`、`MAX_EXPORT_ROWS`、`MAX_HOOK_OUTPUT_CHARS`、`MAX_HUNKS`、`MAX_HUNK_LINES`、`SESSION_SEARCH_MAX_HITS`（8 个；超了同样只截断、夹紧或记下省略了几条，不报错）。

### A5. 改了形状的类型

- `MemoryRecord.disabled`（以及历史 `MemoryRevision.disabled`）：`{ reason: string; atMs }` → `{ reason?: string; atMs }`。读停用原因的代码要处理 `undefined`。
- `ExportedMemoryState` 的停用分支：`reason` 变为可选。
- `MemoryStore.disable(ref, reason, options)`：`reason: string` → `reason: string | undefined`（只放宽，原调用不用改）。
- 批量修改 `{ kind: "disable", reason }`：`reason` 变为可选。
- `DispatchProof` 的 `known-not-happened`：`why: string` → `why?: string`（只放宽）。

## B. 行为变了

1. **停用原因可省。** `memory.disable(ref, undefined, options)` 与批量 `{ kind: "disable" }` 都可以；原因是空白串也当没给，记录上不留 `reason`。给了原因仍以 200 字为界（超了 `MEMORY_NOT_ACCEPTED`）。原来缺原因或空白一律 `MEMORY_NOT_ACCEPTED`。重开后读回、导出、导入同一口径：导出包里无原因的停用是 `{ status: "disabled", atMs }`，导入后仍是无原因的停用。
2. **「已知没发生」不带理由也能收口。** `runtime.effects.reconcile(ref, { kind: "known-not-happened" })`（不给 `why` 或给空白）把对账中的那一笔收成 `failed`；Node、内存、Tauri 三台 Host 同一口径。原来空理由当作无效证明，那一笔继续停在 `reconcile-required`。它和 `person-confirmed-happened` 一样只能由 App 经 `runtime.effects.reconcile` 给，模型与工具够不着；`host-receipt` 对还停在 `unknown` 的一笔仍然无效；已经收口的不重收。
3. **`runtime.idempotent` 认 `outcomeUnknown(...)`**（见 C）：回调抛它时键留在 `pending`，同键再来报 `STORAGE_RECONCILE_REQUIRED`、不自动重做，出口是 `runtime.releaseIdempotent`。认的仍只是 SDK 闭集里以 `_RECONCILE_REQUIRED` 结尾的码；App 自己的错误对象带同名 `code` 照旧放开键（与原来一致）。另：`outcomeUnknown(...)` 若是从一个工具执行器（`runTool` 或登记的执行器）里抛出来的，那一笔副作用（Effect）也会因此进入 `reconcile-required`，需要另用 `runtime.effects.reconcile` 收口——这和放开幂等键的 `releaseIdempotent` 是两件事，各收各的。

## C. 新增

- `outcomeUnknown(message: string): PrologueError`（根入口）：`runtime.idempotent` 回调里报「这次结果不知道，别放开这把键」的具名出口。产出的错误码是 `EFFECT_RECONCILE_REQUIRED`，`message` 进 `safeMessage`，不要放密钥或正文。原来要靠自己 `createPrologueError("…_RECONCILE_REQUIRED", …)` 拼。
- 根入口新增类型导出 `ModelAuthScheme`（`"bearer" | "x-api-key" | "x-goog-api-key" | "none"`）。
- `@prologue/sdk/tauri` 新增类型导出 `PrologueHost`、`HostCapability`、`HostCapabilityManifest`、`ModelAuthScheme`（与根入口同一份类型）。

## D. 注意事项

- **`CollaborationHost.admitDispatch` 收到的 `key` 有两条来路**，App 应把它当不透明字符串，不要另加 1–48 位的格式检查：
  1. 模型调 `dispatch-subagent`（含代码模式脚本和技能配方里点名这个工具的那一步，它们走同一道工具调用检查）：先过工具参数检查（1–48 位字母、数字、`.`、`-`、`_`，首位字母或数字，不含冒号），在任何执行器之前。
  2. 技能以 fork 方式运行（`invoke-skill`）：键由 SDK 自己拼成 `skill.<技能 id>.<8 位十六进制>`，不过那道检查；长度会超过 48（技能 id 为 UUID 时约 51 位），字符集随技能 id。
- 仍会因超限拒绝 App 输入的上限继续导出，App 按它们定界面上的上限，不要另抄一份数字：根入口的 `MAX_BOARD_INPUT_REFS`、`MAX_COMPACTION_SUMMARY_BYTES`、`MAX_ENTRY_KEY_CHARS`、`MAX_RECIPE_STEPS`、`MAX_STEER_CHARS`、`MAX_VERDICT_CHARS`、`MEMORY_META_LIMITS`、`MEMORY_TASK_TEXT_MAX_CHARS`、`QUESTIONNAIRE_LIMITS`。B 窗口检索已取消点名数量拒绝，experimental 的 `SESSION_SEARCH_MAX_SESSIONS` 退役，改为可选 `SessionSearchQuery.maxSessions`。
- 其余有意保留、没删的导出：作为模块配置默认值写进文档的 `DEFAULT_PROBE_MAX_TOKENS`（`config.model.probeMaxTokens`）、`MAX_INSTRUCTION_CHARS`（`config.context.maxInstructionChars`）、`DEFAULT_MEMORY_MAX_REVISIONS_PER_ENTRY` 与各 `DEFAULT_*_LIMITS`；experimental 里没有内部调用方、作为 App 侧检查写进需求的 `assertFixtureUsable`、`assertSinkTyped`、`assertMayElicit`。
- `node.ts` 早已导出 `createNodeMcpAuthPort`，本刀不变。
