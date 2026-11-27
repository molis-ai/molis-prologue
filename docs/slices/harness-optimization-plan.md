# Harness 工程全景优化计划（三窗口消费前置 · 2026-11-23 增补版）

- **状态**：`in-progress`（窗口 A/B 的 KV-Cache、Two-Zone `system`、`attachHere`、`includeUsage`、`MODEL_OUTPUT_TRUNCATED`、静态 `acknowledge-inputs`、阶梯微压缩与 `imageRef` 过期、`AuthenticatedEnvelopes` LRU、`ModelRequestObserved` 标量观测与只读 `Cache-Safe Fork` 已于 PR #142、#143、#144 落地；PR #145 与后续审计修复已落地 Session 生命周期 `WeakRef`/清除回收（含 `composition/core` 会话表清理）、双 Host（Node + Tauri）出网调用体释放与预派发 `useTokens` 清理/过期清扫、`ProtocolCapabilities.promptIncludesCache` 与 `sameJsonValue` 去重；窗口 A/B 其余子项与窗口 C 保持 `planned`。2026-11-19 立项，2026-11-20 经两轮对抗式红队终校校准，对应消费 App Molis Work 决定 57 与决定 58；2026-11-23 经用户批准决策 #1 增补双仓二轮审计新发现的 4 项 SDK KV-Cache 修复至窗口 A/B；前序 [`subagent-user-input.md`](./subagent-user-input.md) 已结项为 `工程通过`）
- **所属队列与总则**：遵循 [`AGENTS.md`](../../AGENTS.md)、[`GOAL.md`](../../GOAL.md)、[`architecture.md`](../product/architecture.md) 与 [`requirement-order.md`](./requirement-order.md)；全部实现严格落在 [`packages/sdk/src/README.md`](../../packages/sdk/src/README.md) 封闭的 29 个模块及 `crates/prologue-host-tauri/` 内，**不新增第 30 个模块**。
- **执行方式**：分三个消费前置窗口顺序推进（窗口 A → 窗口 B → 窗口 C）；每个窗口开工前再拆成单一 `active` 短合同，并按 [`README.md`](./README.md) 下限在真实 Node / Tauri Host 上补齐 live 证据与干净包消费验证。

## 1. 用户完成后能做什么

1. **窗口 A（P0 止血包，对接消费 App 第 91 批 91A）**：消费 App 在多轮模型与 Agent 对话中获得稳定的 Prompt KV-Cache 命中（告别逐轮缓存失效）、流式吐字不再因高频全量状态同步落盘而卡顿、`edit` 补丁不再被 `$&`/`$1`/`$$` 静默破坏，同时根除 4 大红队 P0 暗伤（HTTP 400 上下文溢出分类失效、60s 连接超时杀流、`cancel()` 明文 API Key 驻留、24.85 天定时器溢出）、3 处 `kernel/redact` 密钥漏脱以及协议/熔断/钩子/Tauri 桥接缺陷。
2. **窗口 B（Harness 核心升级包，对接消费 App 第 62 批）**：消费 App 可直接使用 `Two-Zone system` + 阶梯微压、内置 `openai-responses` 协议与 DeepSeek `reasoning_content` 工具轮回放；以静态工具面 + `apply_patch` + `read-resource`/`grep-resource` + 修复透传的 `invokeAll` 并行波（初期仅 `safe-read`）与结构化 `code-mode` 高效驱动工具；长会话具备跨轮持久化压缩检查点、Amp 风格显式 Clean Handoff 与轻量会话树父指针；Memory `AuthenticatedEnvelopes` LRU + Host Scope 区间列行、Skill Frontmatter、子代理模型路由与 Cache-Safe Fork、4 零触发 Hook、5 付费面预算门与 `ModelRequestObserved` 观测字段全部补齐。
3. **窗口 C（OS 级真沙箱窗口，对接消费 App 第 65 批）**：Node Host 与 Rust/Tauri Host 在 macOS（Seatbelt `sandbox-exec`）与 Linux（Bubblewrap `bwrap` / `seccomp`）双平台同步落实 OS 级文件系统／进程隔离与 Host 本地出站域控代理，替换双 Host 的 `sandbox: "absent"`，并在 Linux CI 上运行真实沙箱拒绝测试（Windows Job Object 与干净包 `.d.ts` `tsc --noEmit` 紧随补齐）。

## 2. 当前问题与证据

基于 2026-11-19～20 对现役代码与消费 App 链路的逐模块审计及两轮红队核查（主线基线 `cfb842e4`）：

- **4 大隐蔽 P0 暗伤与 3 处脱敏绕过**：
  1. `node-network.ts:660-674` 与 `lib.rs:1364-1373` 对 HTTP 400 丢弃响应体且未调用 `response.body?.cancel()`，导致 `isContextOverflow()` 在真实 Host 上 100% 失效且存在 undici 连接泄漏（SSE 200 错误帧同源）；
  2. `node-network.ts:571-574` 与 `node-outbound.ts` 将 `connectTimeoutMs`（60s）用作整次请求总超时、收到响应头后从未撤销，且 `L710/725` 漏调 `setStatus("failed")`；
  3. 预派发 `cancel()` 漏删 `useTokens` 致明文 API Key 驻留内存、`calls` 保留大请求体、双 Host `background` 无界增长；
  4. `queue.ts:233-349`（`BL-prologue-queue-timer-overflow`）及 `chain.ts:898`、`assemble-orchestration.ts:218,416`（含 `heartbeats` 1ms 死循环）存在 24.85 天 `setTimeout` 溢出；
  5. `ui-control/core/surface.ts:491`、`data-source/core/registry.ts:212`、`mcp/core/invoke.ts:92` 绕过 `kernel/redact`，存在密钥/原始路径漏脱。
- **KV-Cache、流式热路径与控制面缺陷**：请求缓存指纹混入每轮递增的 `scope.history.length`；Anthropic 仅单断点且截断工具 JSON 未拒执行；`start.attachments` 在首轮错挂到尾部数据消息（`mounted`/`memory-recall`），且自第 2 轮起在 Anthropic 跳到 `tool_result`、在 OpenAI 跳到 steer `user` 消息（`model/plugin/anthropic-compatible.ts`、`openai-compatible.ts`），持续改写历史前缀；OpenAI 流式缺可配 `stream_options.include_usage`；`session/core/run.ts` 在高频流式增量上同步阻塞 `await onProgress`；`edit` 字符串替换被 `$&`/`$1`/`$$` 损坏且无唯一性校验；熔断器被两步循环/只读重复读/叙述文本绕过；`ToolInvoker` 漏 `origin`/`safe-read` `fireAfter`、`subagent-start`、`turnResampled`、`contextRemaining`、`rewinds`、`fork`、`surfaces.ts:463`、`bounded-script` 误报可用、Tauri 3 处安全/矛盾 Bug（`/tmp`、`use_tokens`、`x-goog-api-key`）。
- **协议、工具面、长会话、Memory 与观测缺口**：缺 `Two-Zone system`、`openai-responses` 与 DeepSeek `reasoning_content` 回放；子代理 `heldStepNote`（`composition/core/subagent-dispatch.ts`）把每步唯一 `{ board, node }` 写入静态 `system` 阻断同批子代理系统缓存复用；`acknowledge-inputs` JSON Schema 随 `hasTodos()` 轮中翻转改写 `tools[]`（`composition/core/agent-run-recipe.ts`、`agent-run-collaborators.ts`）；`microCompactObservations`（`context/core/compaction.ts`）压旧观察时未清理旧 `imageRef`，导致旧截图每轮重发；`ToolInvoker.invokeAll()`（`invoke.ts:914`）硬传 3 个 `undefined` 漏传 `onAwaiting`/`onAwaitingInput`/`onAwaitingInputClosed`/`signal` 且 `L905` 漏查 `input.allowed`；`ResourceStore` 溢出后无 `read-resource`/`grep-resource` 且 Host 64 KiB 硬截断；`code-mode.ts` 强转字符串导致 `forEach` 无法遍历结构化步骤输出；压缩检查点未跨 Run 持久化；`AuthenticatedEnvelopes` 1024 FIFO 淘汰与无 scope 区间列表导致消费 App `BL-1072` 缓存悬崖；`SKILL.md` 缺 YAML Frontmatter 解析；`FrozenCharacter.model` 未路由；4 个 Hook 事件零触发；5 个付费面绕过 `usage.assertCanDispatch()`；`ModelRequestObserved` 缺 TTFT／耗时／前缀哈希／`promptIncludesCache`；双 Host 沙箱仍报 `sandbox: "absent"`。

## 3. 分窗口范围、调用链与落点模块

所有改动沿既有公开入口 `createRuntime → Session → Agent / Model / Tool / Effect-Policy → Host Port` 推进，**不引入第二套执行核、第二套状态账或越权暗门**。

### 当前落地状态（2026-11-27）

- **已落地（PR #142–#145 及审计修复）**：
  - **窗口 A1 内存与许可回收子集**：`session/core/lifecycle.ts` 升级为 `WeakRef` + `FinalizationRegistry` 闲置/临时回收（`begin()` 释放闭包幂等），同步清理 `composition/core` 的 `knownSessions`/`sessionPacks`/`sessionDynamicTools`/`subagentLineage`（清除与临时会话 GC 双路释放）；Node Host（`NodeNetworkCalls`）与 Tauri Host（`crates/prologue-host-tauri/src/network_calls.rs`）统一落实在途/有界终态拆分（1024 上限）、结算即释放请求体、终态不可被迟到 `cancel()` 改写、非终态异常归为 `failed`、预派发 `cancel()` 立即清除未用 `useTokens` 及 `prepare()` 清扫过期孤儿调用；`agent-network-boundary` 结算即释放 `request`/`memory` 副本并在 `close()` 跳过已结算句柄。
  - **窗口 A2 缓存子集**：Agent 缓存指纹移除逐轮递增的 `scope.history.length` 并纳入静态 `system` 前缀（仅 Dynamic `system` 时参与哈希，且仅在真正派发后才写 `lastSent` 避免首轮预派发失败误杀备选目标）、`toolsFingerprint`、`compactionEpoch`、`microCompactionCutKey`（单次 `singleShotCacheFingerprint` 同步按 Two-Zone 对齐）；`start.attachments` 经 `attachHere` 永久锚定在原始 `user` 任务消息上（全量压缩保留任务后仍不漂移，空文本纯图消息不生成空文本块）；Anthropic 严守 ≤4 断点（仅静态 `system` 挂 `{ type: "ephemeral" }`、动态区不挂、`messages.length >= 2` 才加对话断点）；Anthropic 与 OpenAI 在 `max-tokens` 截断工具 JSON（含空参数截断场景）时统一以 `MODEL_OUTPUT_TRUNCATED` 拒执行，且双协议 `parseArgs` 均走 `repairArguments`；`UsageLedger`/`RunBudget` 纳入 `cacheRead`/`cacheWrite`（`ProtocolCapabilities.promptIncludesCache` 公开暴露并透传至 `readReportedUsage`）；OpenAI `stream_options.include_usage` 为 opt-in（`params.includeUsage` / `config.model.includeUsage`，按实际命中协议判定）。
  - **窗口 B1/B2/B3/B4 缓存、观测与只读分叉子集**：Two-Zone `system`（`ModelMessage.zone` / `ContextItem.zone` + `AgentContextOptions.dynamicInstructions`，含 `workspace: "none"`/`"app"`，两区同保 `trust: "instruction"` 守 `S-13`，单次与线协议层同样拒绝非法或非 `system` `zone`）；`history: "session"` 续聊保留本轮 Static/Dynamic `system`（Session 账仍仅记本轮 `user`）；子代理 `heldStepNote` 迁入 Dynamic `system`；全部出网 JSON 走 `stableStringify` 且 `dynamicTools` 确定性排序；`acknowledge-inputs` `todo` 目标静态化；阶梯微压缩 `config.context.microCompaction.stepTurns`（默认 4，直调省略时回落 1）同步剥离旧观察 `imageRef` 且 `visibleTokens` 计量 `sentHistory`；`AuthenticatedEnvelopes` 升级为 1024 LRU；`ModelRequestObserved` 补 `ttftMs`/`durationMs`/`httpStatus`/`prefixHash`/`toolsHash`/`promptIncludesCache`（未派发前关闭报 `not-dispatched`）；只读 `Cache-Safe Fork`（`prepareCacheSafeFork` / `SubagentRequest.cacheSafeFork`，强制 `safe-read`（含目录/MCP 工具 `effectKind` 识别）/ `plan` / `read-only` / `web: false`，同根只读时继承父级 `promptMessages` 静态 `system` 与 `projectTrusted`/`homeInstructions`/`nestedRules`，并通过持久化 `envelope` 锁跨 `subagents.continue`）；`sameJsonValue` 完成去重。
- **仍处 `planned`（尚未实施）**：
  - 窗口 A 剩余：A1 其余项（HTTP 400/413/422 读 4 KiB 溢出分类与全非 2xx cancel、60s `connectTimeoutMs` 撤计时器、双 Host `background` FIFO 128 封顶、24.85 天定时器溢出与 3 处 `kernel/redact` 脱敏）、A2 其余 4 项非缓存协议项、A3（`edit` `$` 防损坏与 `replaceAll`、`session/core/run.ts` 全序持久屏障）、A4（新滑动窗口熔断器、控制面/钩子/Tauri 3 处 Bug）。
  - 窗口 B 剩余：`openai-responses` 协议适配器、DeepSeek `reasoning_content` 工具轮回放、`apply_patch`/`read-resource`/`grep-resource`/修 `ToolInvoker.invokeAll` 并行波/结构化 `code-mode`、持久化跨轮 `compaction-checkpoint`、Clean Handoff 与会话树父指针、`SKILL.md` Frontmatter、`FrozenCharacter.model` 路由、4 零触发 Hook、5 付费面预算门与其余收敛项。
  - 窗口 C 全部：双平台 OS 沙箱（Seatbelt / Bubblewrap）、Host 本地出站域控代理、Tauri `"hook"` 独立通道与背压。

### 窗口 A：P0 止血包（对接消费 App 第 91 批 91A）

| 子项 | 内容（含两轮红队强制护栏） | 落点模块（唯一 owner） |
| --- | --- | --- |
| A1 · 4 大红队 P0 暗伤与 3 处脱敏修复 | ① HTTP 400/413/422 在 Host 内读 ≤4 KiB 分类上下文溢出，**严禁把原始 400 正文放入 `safeMessage`**，保持 `MODEL_HTTP_ERROR` 并抛固定脱敏文案（保 `session-error-status.live.test.ts:40`），全非 2xx 调 `response.body?.cancel()`，SSE 200 错误帧同源分类；② `connectTimeoutMs` 收到响应头即 `clearTimeout` + Tauri 脱离整请求 timeout；③ **（Node + Tauri 出网体释放与 `useTokens` 清理已于 #145 及审计修复落地；剩双 Host `background` 已结束项 FIFO 128 封顶）**；④ `queue.ts:349` 必须写 `rearm(Math.max(nowMs, await deps.now()))`（保 `queue.test.ts:420`）+ `kernel/core/` 抽 `armBoundedTimeout` 修 `chain.ts:898` 与 `assemble-orchestration.ts:218,416` 3 处 24.85 天溢出；⑤ `ui-control/core/surface.ts:491`、`data-source/core/registry.ts:212`、`mcp/core/invoke.ts:92` 统一组合 `redactSecrets` + `redactRawPaths` | `host/`、`kernel/`、`orchestration/`、`effect-policy/`、`context/`、`ui-control/`、`data-source/`、`mcp/`、`crates/prologue-host-tauri/` |
| A2 · KV-Cache 与多厂商协议止血 | 缓存指纹移除 `scope.history.length` 并补 `toolsFingerprint`/`microCompactionCutKey`（重写 `prompt-cache-prefix.test.ts:160-173`）；**`runtime:clock` 保持在 `developer` 层不移出**；**修复 `start.attachments` 首轮错挂到尾部数据消息与第 2 轮起跳动到 Anthropic `tool_result` / OpenAI steer `user` 消息的缺陷**（`model/plugin/anthropic-compatible.ts`、`openai-compatible.ts`），使开场附件永久锚定在原始 `user` 任务消息上；Anthropic 严守 ≤4 断点（有 `system` 时仅 `messages.length >= 2` 打对话断点、默认 `{ type: "ephemeral" }` 禁默认发 `ttl: "1h"`）、拒绝 `max-tokens` 截断工具 JSON（`MODEL_OUTPUT_TRUNCATED`）、将 `cacheRead`/`cacheWrite` 纳入 `usage`/`budget` 记账；OpenAI `stream_options.include_usage` 做成可配/opt-in（保持 `supportsPromptCache: false`，不无条件发 `prompt_cache_key`）；其余 4 项非缓存 A2 协议项留作窗口 A 后续切片（双协议 `thinking`/`reasoningEffort` 开启时剥离 `temperature`、OpenAI 推理模型 `max_completion_tokens`、Anthropic `{ type: "enabled", budget_tokens }`、`PROVIDER_SAYS_RETRY` 补 `529`/`500`） | `agent/`、`context/`、`model/` |
| A3 · `edit` 安全修复与流式全序持久屏障 | `workspace/` `edit` 改为 `slice()`/`split().join()` 免疫 `$&`/`$$`/`$'` 损坏，新增 `replaceAll?: boolean` 并在非 `replaceAll` 时强制唯一匹配；`session/core/run.ts` 采用**全序持久屏障契约**：仅当 `durablePending === false`（前方无未落盘持久事件）时快放 `text-delta`/`reasoning-delta`，任何持久事件、`flushProgress()`、`onSeal()`、`onTerminal()` 刷全量 `buffer`，并增加 `consumedInjectionIds` 缓存（同步更新 `session/README.md:82` 与 `session-lifecycle.test.ts:410-448`） | `workspace/`、`session/`、`tool/` |
| A4 · 熔断器重做、控制面与 Tauri 3 处 Bug | 熔断器升级滑动窗口（K=12）+ N-步循环（周期 1–4）+ canonical JSON 参数指纹 + 连续只读重复调用计入 + 叙述文本不清错误计数 + 熔断前 Loop Nudge；修 `ToolInvoker` `origin`/`safe-read` `fireAfter`/`fireObserved` 脱敏防喂错、`subagent-start` 拦截、`turnResampled`、`contextRemaining` 实时计量、`rewinds`、`forkSession` 摘要、`surfaces.ts:463` 凭据列表、`bounded-script` 留闭集报 `available: false`、`sleepUnlessCancelled` 监听 `AbortSignal`、`skills.snapshot()` COW、清 `loop-reply:273`、`config.ts:536`、`oauth-node.ts`、`UTF8_ENCODER` 单例；Tauri Host 修 `/tmp`、`use_tokens` 与 `tauri.ts:135` 解除 `x-goog-api-key` 误拦截 | `agent/`、`session/`、`orchestration/`、`hooks/`、`skill/`、`tool/`、`composition/`、`host/`、`crates/prologue-host-tauri/` |

### 窗口 B：Harness 核心升级包（对接消费 App 第 62 批）

| 子项 | 内容（含两轮红队强制护栏） | 落点模块（唯一 owner） |
| --- | --- | --- |
| B1 · Two-Zone `system` 与协议栈扩展 | **Two-Zone `system`**（静态缓存区 + 动态非缓存区，同保留 `instruction` 信任级别守消费 App `S-13`；Anthropic 仅在静态区打 `cache_control`、动态区不打断点）；**将子代理 `heldStepNote`（`composition/core/subagent-dispatch.ts`）迁出静态 `system`，落入 Dynamic `system` 区（保留 `trust: "instruction"` 与 `role: "system"`）或首条子代理用户消息，消除 `{ board, node }` 对系统缓存前缀的污染**；新增内置 `openai-responses` 协议适配器（`/v1/responses`、Reasoning Summary、可选 `/responses/compact`）；DeepSeek / OpenAI 兼容端点开启同模型工具轮 `reasoning_content` 回放；Anthropic 补 `output_config`/`structuredOutput`/`parallelToolCalls` 与按需 `defer_loading`；全部出网 JSON 走**确定性键序序列化**且 `dynamicTools` 确定性排序 | `model/`、`context/`、`composition/`、`tool/` |
| B2 · 静态工具面、ACI、修复 `invokeAll` 与 `code-mode` | 配合消费 App 静态工具面（通过工具观察回传 Schema）；**静态化 `acknowledge-inputs` JSON Schema（`composition/core/agent-run-recipe.ts`、`agent-run-collaborators.ts`），使 `hasTodos()` 轮中翻转不再改写 `tools[]`**；新增 `apply_patch` 多段原子编辑、`read-resource`/`grep-resource` 按需检索溢出 `ResourceStore` 并解除 Host 64 KiB 进程输出硬销毁；**先修 `ToolInvoker.invokeAll()`（`invoke.ts:914` 透传 `onAwaiting`/`onAwaitingInput`/`onAwaitingInputClosed`/`signal` 及 `L905` 查 `input.allowed` 锁表）再接入 Agent Loop，初期仅对 `safe-read` 启自动并行波**；`code-mode.ts` 升级结构化 JSON 步骤传值、`jsonPath` 与行切分；`core+search` 工具发现升级 | `tool/`、`workspace/`、`resource/`、`agent/`、`host/`、`composition/` |
| B3 · 长会话、阶梯微压与会话树 | 持久化跨轮 `compaction-checkpoint`（动态窗口 70–80%，保留失败工具轨迹；微压缩改为分批阶梯触发、**`microCompactObservations`（`context/core/compaction.ts`）在压缩旧工具观察时同步过期清理旧 `imageRef`**，且 `visibleTokens` 测 `sentHistory`）；引入 Amp 风格显式 Clean Handoff 原语与轻量会话树父指针（`parentRunId`/`anchorSeq`）；支持 `effect-approval`/`sleep` 优雅停泊与 `control.steer` 三档（`interrupt`/`next-boundary`/`after-run`）；接线 `handoff.ts` `filterHistory` 并晋升出 `EXPERIMENTAL`；`leave-plan` 仅在 `AgentLoop` 等待防死锁 | `context/`、`session/`、`agent/`、`composition/` |
| B4 · Memory / Skill / 编排 / Hook / 预算 / 观测与收敛 | `AuthenticatedEnvelopes` 1024 FIFO 升级为 **LRU** + Host 按 `scope` 区间列记忆行（关闭消费 App `BL-1072`/`BL-1073`，供第 63A 批消费）；`SKILL.md` YAML Frontmatter 解析、内联正文独立上下文通道与 `skill-invoked` 事件；启用 `FrozenCharacter.model` 子代理路由与只读子代理 **Cache-Safe Fork**；补齐 4 个零触发 Hook（`tool-failed` **叠加**而非替代 `tool-after(ok:false)`、`session-start`/`session-end`/`session-stop-failed`）；5 付费面补 `usage.assertCanDispatch()` + `speech`/`search` 走 `createModelResponses`、`runtimeProbeModel` 走协议槽补 `anthropic-version`；`ModelRequestObserved` 补 `ttftMs`/`durationMs`/`httpStatus`/`prefixHash`/`toolsHash`/`promptIncludesCache`（供第 63 批 Piece 0）；`CircuitBreaker.noteError`、`structured.ts` JSON fence、`session.startRun` 重试、可变策略规则、`config.source`/`missingCapabilities`/`mergeSlotDeclarations`、内联冻结角色（保 `subagents.continue`，禁对注册表盲 LRU）；修 `public-surface.test.ts` 后将未接 `Runtime` 的 `data-source`/`plugin` 5 值迁回 `experimental.ts`；仓内安全去重（`sameJsonValue`/`optionalPreviewId`/2 处绕过 `sniffMediaType`/SHA-256/`openai`&`anthropic` 共享 SSE/`textTranscript`） | `memory/`、`host/`、`skill/`、`character/`、`orchestration/`、`hooks/`、`model/`、`effect-policy/`、`observability/`、`composition/`、`runtime/` |

### 窗口 C：OS 级真沙箱与原生通道（对接消费 App 第 65 批）

| 子项 | 内容 | 落点模块（唯一 owner） |
| --- | --- | --- |
| C1 · 双平台 OS 沙箱 | macOS Seatbelt（`sandbox-exec`）与 Linux Bubblewrap（`bwrap`）/`seccomp` 同步落地，替换 Node Host 与 Rust/Tauri Host 的 `sandbox: "absent"`，确保 Linux CI 可运行真实 OS 沙箱越界拒绝测试；Windows Job Object 与干净包 `.d.ts` `tsc --noEmit` 紧随补齐 | `host/`、`effect-policy/`、`crates/prologue-host-tauri/` |
| C2 · Host 本地出站域控代理 | 在 Host 层按授权域名白名单／禁网策略强制拦截子进程出站网络请求（含 DNS 重绑定防护），禁止绕过 Host 策略直连外网 | `host/`、`effect-policy/`、`crates/prologue-host-tauri/` |
| C3 · 原生通道与背压 | Tauri 增设独立 `"hook"` 通道并实现流式 stdio 滑动窗口背压，避免大输出撑爆 IPC 缓冲 | `host/`、`crates/prologue-host-tauri/` |

## 4. 四层边界拆分（对齐 `AGENTS.md` §3.7）

1. **硬边界（不可配、不可插件关掉）**：密钥仍留在原生 Host 不进 JS 域（且 `cancel()` 必清 `useTokens`、脱敏必走 `kernel/redact`、HTTP 400 正文不进 `safeMessage`）；副作用单链与 `effect-policy` 门控不变；并行波 `lockOn` 写路径互斥不变；截断工具 JSON 必拒执行；`edit` 唯一性冲突必拒落盘；OS 沙箱与本地出站域控代理在 Host 侧最终强制；`code-mode` 与资源读取不得越出授权根；`usage.assertCanDispatch()` 覆盖全部付费面。
2. **插件 / 可装配（槽实现）**：`openai-responses` 作为内置 `model-protocol` adapter 挂入现有槽（消费 App 仍可覆盖或扩展）；`context-compaction` 摘要器仍由消费 App 注入，不内置默认模型；`exporter` 槽不变。
3. **App 可配置**：各模块阈值仍按 `config.<module>` 分组（`model` 的 `promptCache` / `includeUsage` / `reasoning`、`context` 的压缩窗口比例与微压缩步长、`tool` 的 `defer_loading` 与每工具观察上限、`orchestration` 的子代理模型路由、`memory` 的 LRU 容量），不向 `createRuntime` 顶层堆砌新旋钮。
4. **终端用户可调**：是否启用 Clean Handoff、联网与沙箱授权档位、模型选择与审批确认归消费 App 界面，SDK 只消费已冻结输入并发射脱敏事件与回执。

## 5. 不包含项与工程红线

- 尚未实施的 `planned` 子项不提前勾 `[x]`，开工前须另立独立 `active` 短合同；已落地子集见上方「当前落地状态」。
- 不新增第 30 个 SDK 模块，不为消费 App 的特定产品概念在 Prologue 内核增加业务分支。
- **CI / 棘轮硬红线**：全仓现存 **94 个已超限单元**（10 个 `>800` 行行为文件 + 84 个超限函数／类；其中窗口 A/B 高频触碰的热点超限单元包括 `node-network.ts` `NodeNetwork`、`run.ts` `startRun`、`invoke.ts`、`chain.ts`、`node-processes.ts` `NodeProcesses`、`tauri.ts`、`system.ts`、`session.ts`，纯类型文件 `runtime.ts` 不计入行为文件），改动任一已超限单元时新逻辑一律抽外部辅助函数严守 `scripts/quality-ratchet.mjs` 0 增长；窗口 B 严守 `composition/core` 40 文件 / 13,500 行上限（当前 36/40、余 513 行）；`scripts/quality.mjs:51-54` 无条件跑 `cargo` 与 `tauri-contract.test.ts`，Rust/TS 契约须同步保持全绿。
- 不以内存假 Host 或字符串匹配测试替代真实 Node / Tauri Host 验证；窗口 C 在 macOS 与 Linux 分别要求真实的进程越界与断网拒绝证据。

## 6. 正常、失败、取消与恢复预期

- **窗口 A**：流式中断／取消后，全序持久屏障确保已确认终态与审批等待点可重启恢复、不丢终态且不乱序；HTTP 400 上下文溢出在 Host 内分类抛固定脱敏文案、不泄原始响应体、无连接泄漏；`cancel()` 立即清除明文 `useTokens` 且 `prepare→cancel→execute` 保持返回 `"cancelled"`；截断工具 JSON 返回稳定错误码并零副作用；`edit` 多重命中或无命中返回清晰诊断不改写文件。
- **窗口 B**：`openai-responses` 断流、取消与未知状态沿既有 `model` 终态与用量收口规则处理；持久化压缩检查点写入失败或取消时不提交且不破坏原历史；Clean Handoff 显式生成带父指针的新会话基线，原会话历史完整保留；并行波初期仅对 `safe-read` 自动并行，任一步取消或失败按既有锁与回执对账，不自动重放非幂等副作用。
- **窗口 C**：OS 沙箱探测缺失或不可用时明确报能力不可用／按策略拒绝，**禁止静默降级为无沙箱放行**；沙箱或出站代理拒绝必须返回可区分的稳定拒绝码，且无残余孤儿进程。

## 7. 验证命令与完成标准（各窗口开工时执行）

每个窗口单独进入 `active` 后，完成前须全部满足：

1. TypeScript 类型检查、单测、结构守卫测试（`test/live-tree.test.ts`）、`quality-ratchet`、`cargo fmt/clippy/test` + `tauri-contract.test.ts` 与文档链接检查（`node scripts/check-doc-links.mjs`）全绿。
2. 独立干净包（`npm pack` 安装验证）+ 真实 Node Host（以及涉及原生桥接／沙箱的 Rust/Tauri Host）live 测试通过；缺 Key 或缺平台环境须如实标注「未跑」，不得跳过冒充通过。
3. 公开 API 快照与相关模块 README 的「可配与可换」同步更新，且消费 App 侧金样与回归测试在换包窗口一并复核。
