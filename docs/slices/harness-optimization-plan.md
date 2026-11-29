# Harness 工程全景优化计划（三窗口消费前置 · 2026-11-28 决定 70 校准版）

- **状态**：`in-progress`（窗口 A/B 的 KV-Cache、Two-Zone `system`、`attachHere`、`includeUsage`、`MODEL_OUTPUT_TRUNCATED`、阶梯微压缩与 `imageRef` 过期、`AuthenticatedEnvelopes` LRU、`ModelRequestObserved` 标量观测与只读 `Cache-Safe Fork` 已于 PR #142、#143、#144 落地；PR #145 与后续审计修复已落地 Session 生命周期 `WeakRef`/清除回收（含 `composition/core` 会话表清理）、双 Host（Node + Tauri）出网调用体释放与预派发 `useTokens` 清理/过期清扫、`ProtocolCapabilities.promptIncludesCache` 与 `sameJsonValue` 去重；2026-11-28 按消费 App Molis Work 决定 70 与 [`slimming-batch-113.md`](./slimming-batch-113.md) 校准：**彻底删除窗口 A4 过激熔断器（`D-32`）与无权威 `acknowledge-inputs`（`A-01`/`D-53`）**，将窗口 A 剩余未上项（`A1`/`A3` 与控制面/Tauri 真 Bug 修复）并入消费 App 第 `113-7` 批**唯一一次换包窗口**（`91-2` 零重复换包），窗口 B 其余子项与窗口 C 按 `D-28`/`D-50`/`D-51`/`D-64` 校准后保持 `planned`；前序 [`subagent-user-input.md`](./subagent-user-input.md) 已结项为 `工程通过`）
- **所属队列与总则**：遵循 [`AGENTS.md`](../../AGENTS.md)、[`GOAL.md`](../../GOAL.md)、[`architecture.md`](../product/architecture.md)、[`requirement-order.md`](./requirement-order.md) 与 [`slimming-batch-113.md`](./slimming-batch-113.md)；全部实现严格落在 [`packages/sdk/src/README.md`](../../packages/sdk/src/README.md) 封闭的 29 个模块及 `crates/prologue-host-tauri/` 内，**不新增第 30 个模块**。
- **执行方式**：分三个消费前置窗口顺序推进（窗口 A 并入第 `113-7` 批唯一换包 → 窗口 B → 窗口 C）；每个窗口开工前再拆成单一 `active` 短合同，并按 [`README.md`](./README.md) 下限在真实 Node / Tauri Host 上补齐 live 证据与干净包消费验证。

## 1. 用户完成后能做什么

1. **窗口 A（P0 止血包，并入消费 App 第 `113-7` 批唯一一次换包，消除 `91-2` 重复换包）**：消费 App 在多轮模型与 Agent 对话中获得稳定的 Prompt KV-Cache 命中（告别逐轮缓存失效）、流式吐字走 `host/log` 合并块追加写热路径（`D-62`）不再因高频全量重加密 `fsync` 而卡顿、`edit` 补丁不再被 `$&`/`$1`/`$$` 静默破坏，同时根除 4 大红队 P0 暗伤（HTTP 400 闭集零泄密 `providerReason` 救活自动溢出压缩 `D-36`、60s 连接超时收头撤销切空闲超时、`cancel()` 明文 API Key 驻留、24.85 天定时器溢出）、3 处 `kernel/redact` 密钥漏脱以及协议/控制面/钩子/Tauri 真实缺陷（**原 A4 过激熔断器已按 `D-32` 彻底删除**）。
2. **窗口 B（Harness 核心升级包，对接消费 App 第 62 批）**：消费 App 可直接使用 `Two-Zone system` + 阶梯微压、内置 `openai-responses` 协议与 DeepSeek `reasoning_content` 工具轮回放；以精简 **6–8 核心必带系统工具 + 按场景扩展**、隐藏未实现 `bounded-script`、开放 `pinnedToolNames` 常驻高频工具、`apply_patch` + `read-resource`/`grep-resource` + **80% 资源池自动 GC**（`D-51`）、修复透传并接入并发池的 `invokeAll` 并行波（`D-63`）与增强纯数据只读算子的 `code-mode` 高效驱动工具；长会话具备跨轮持久化压缩检查点、Amp 风格显式 Clean Handoff 与轻量会话树父指针；Memory 独占本机长连接 + 写代数缓存（`<5ms`）+ 坏行隔离 + 轻量观测（`D-64`）、Skill Frontmatter、子代理模型路由与 Cache-Safe Fork、4 零触发 Hook、**`probeModel` 彻底脱钩业务预算门 + `cacheRead` 折算计费 + `priceEstimator`（`D-50`）**与 `ModelRequestObserved` 观测字段全部补齐。
3. **窗口 C（OS 级真沙箱窗口，对接消费 App 第 65 批 · 按 `D-28` 校准）**：Node Host 与 Rust/Tauri Host 在 macOS（Seatbelt `sandbox-exec`）与 Linux（Bubblewrap `bwrap` / `seccomp`）双平台同步落实 OS 级文件系统／进程隔离；**当 OS 沙箱探测不可用时诚实醒目标注风险，允许消费 App 在用户知情自愿确认后放行（不再永久硬锁死）**；出站网络按**断网零代理**、**联网本地 CONNECT 域控隧道 + 常用开发包源预设 + 兼容本机 VPN / Fake-IP** 落地，并在 Linux CI 上运行真实沙箱拒绝测试（Windows Job Object 与干净包 `.d.ts` `tsc --noEmit` 紧随补齐）。

## 2. 当前问题与证据

基于 2026-11-19～20 与 2026-11-28 两轮现役代码审计（主线基线 `8c80bab3`）：

- **4 大隐蔽 P0 暗伤与 3 处脱敏绕过**：
  1. `node-network.ts:660-674` 与 `lib.rs:1364-1373` 对 HTTP 400 丢弃响应体且未调用 `response.body?.cancel()`，导致 `isContextOverflow()` 在真实 Host 上 100% 失效且存在 undici 连接泄漏（SSE 200 错误帧同源）；
  2. `node-network.ts:571-574` 与 `node-outbound.ts` 将 `connectTimeoutMs`（60s）用作整次请求总超时、收到响应头后从未撤销，且 `L710/725` 漏调 `setStatus("failed")`；
  3. 预派发 `cancel()` 漏删 `useTokens` 致明文 API Key 驻留内存、`calls` 保留大请求体、双 Host `background` 无界增长（`useTokens` 与调用体释放已于 #145 落地，剩双 Host 后台出力与退出回执分离）；
  4. `queue.ts:233-349`（`BL-prologue-queue-timer-overflow`）及 `chain.ts:898`、`assemble-orchestration.ts:218,416`（含 `heartbeats` 1ms 死循环）存在 24.85 天 `setTimeout` 溢出；
  5. `ui-control/core/surface.ts:491`、`data-source/core/registry.ts:212`、`mcp/core/invoke.ts:92` 绕过 `kernel/redact`，存在密钥/原始路径漏脱。
- **KV-Cache、流式热路径与控制面缺陷**：请求缓存指纹混入每轮递增的 `scope.history.length`（已于 #142 修复）；Anthropic 仅单断点且截断工具 JSON 未拒执行（已于 #142 修复）；`start.attachments` 锚定缺陷（已于 #142 修复）；`session/core/run.ts` 在高频流式增量上同步阻塞整份重加密 `fsync` 且清空全库认证缓存；`edit` 字符串替换被 `$&`/`$1`/`$$` 损坏且无唯一性校验；旧版过激熔断器因忽略结果哈希频繁误杀正常 `edit → test → fix` 调试循环（**已按 `D-32` 彻底删除，不再升级为窗口 A4 滑动窗口熔断器**）；`ToolInvoker` 漏 `origin`/`safe-read` `fireAfter`、`subagent-start`、`turnResampled`、`contextRemaining`、`rewinds`、`fork`、`surfaces.ts:463`、`bounded-script` 占坑空桩、Tauri 3 处安全/矛盾 Bug（`/tmp`、`use_tokens`、`x-goog-api-key`）。
- **协议、工具面、长会话、Memory 与观测缺口**：缺 `openai-responses` 与 DeepSeek `reasoning_content` 回放；`acknowledge-inputs` 整套官僚提醒与工具（**已按 `A-01`/`D-53` 彻底删除**）；`ToolInvoker.invokeAll()`（`invoke.ts:914`）硬传 3 个 `undefined` 漏传 `onAwaiting`/`onAwaitingInput`/`onAwaitingInputClosed`/`signal` 且 `L905` 漏查 `input.allowed`、超 4 并发硬拒连坐取消；`ResourceStore` 溢出后无 `read-resource`/`grep-resource`、缺 80% 自动 GC 且 Host 64 KiB 进程输出硬截断；`code-mode.ts` 强转字符串导致 `forEach` 无法遍历结构化步骤输出；压缩检查点未跨 Run 持久化；`SKILL.md` 缺 YAML Frontmatter 解析；`FrozenCharacter.model` 未路由；4 个 Hook 事件零触发；`probeModel` 错绑业务预算门、`cacheRead` 1:1 惩罚开缓存、缺 `priceEstimator`；独占本机记忆热路径反复重鉴重读无写代数缓存；双 Host 沙箱仍报 `sandbox: "absent"`。

## 3. 分窗口范围、调用链与落点模块

所有改动沿既有公开入口 `createRuntime → Session → Agent / Model / Tool / Effect-Policy → Host Port` 推进，**不引入第二套执行核、第二套状态账或越权暗门**。

### 当前落地状态（2026-11-28）

- **已落地（PR #142–#146 及审计修复）**：
  - **窗口 A1 内存与许可回收子集**：`session/core/lifecycle.ts` 升级为 `WeakRef` + `FinalizationRegistry` 闲置/临时回收（`begin()` 释放闭包幂等），同步清理 `composition/core` 的 `knownSessions`/`sessionPacks`/`sessionDynamicTools`/`subagentLineage`（清除与临时会话 GC 双路释放）；Node Host（`NodeNetworkCalls`）与 Tauri Host（`crates/prologue-host-tauri/src/network_calls.rs`）统一落实在途/有界终态拆分（1024 上限）、结算即释放请求体、终态不可被迟到 `cancel()` 改写、非终态异常归为 `failed`、预派发 `cancel()` 立即清除未用 `useTokens` 及 `prepare()` 清扫过期孤儿调用；`agent-network-boundary` 结算即释放 `request`/`memory` 副本并在 `close()` 跳过已结算句柄。
  - **窗口 A2 缓存子集**：Agent 缓存指纹移除逐轮递增的 `scope.history.length` 并纳入静态 `system` 前缀（仅 Dynamic `system` 时参与哈希，且仅在真正派发后才写 `lastSent` 避免首轮预派发失败误杀备选目标）、`toolsFingerprint`、`compactionEpoch`、`microCompactionCutKey`（单次 `singleShotCacheFingerprint` 同步按 Two-Zone 对齐）；`start.attachments` 经 `attachHere` 永久锚定在原始 `user` 任务消息上（全量压缩保留任务后仍不漂移，空文本纯图消息不生成空文本块）；Anthropic 严守 ≤4 断点（仅静态 `system` 挂 `{ type: "ephemeral" }`、动态区不挂、`messages.length >= 2` 才加对话断点）；Anthropic 与 OpenAI 在 `max-tokens` 截断工具 JSON 时统一以 `MODEL_OUTPUT_TRUNCATED` 拒执行（`HP-01` 将修复零参数工具误判），且双协议 `parseArgs` 均走 `repairArguments`；`UsageLedger`/`RunBudget` 纳入 `cacheRead`/`cacheWrite`（`ProtocolCapabilities.promptIncludesCache` 公开暴露并透传至 `readReportedUsage`）；OpenAI `stream_options.include_usage` 为 opt-in（`params.includeUsage` / `config.model.includeUsage`，按实际命中协议判定）。
  - **窗口 B1/B2/B3/B4 缓存、观测与只读分叉子集**：Two-Zone `system`（`ModelMessage.zone` / `ContextItem.zone` + `AgentContextOptions.dynamicInstructions`，含 `workspace: "none"`/`"app"`，两区同保 `trust: "instruction"`）；`history: "session"` 续聊保留本轮 Static/Dynamic `system`（Session 账仍仅记本轮 `user`）；子代理 `heldStepNote` 迁入 Dynamic `system`；全部出网 JSON 走 `stableStringify` 且 `dynamicTools` 确定性排序；阶梯微压缩 `config.context.microCompaction.stepTurns`（默认 4，直调省略时回落 1）同步剥离旧观察 `imageRef` 且 `visibleTokens` 计量 `sentHistory`；`AuthenticatedEnvelopes` 升级为 1024 LRU；`ModelRequestObserved` 补 `ttftMs`/`durationMs`/`httpStatus`/`prefixHash`/`toolsHash`/`promptIncludesCache`（未派发前关闭报 `not-dispatched`）；只读 `Cache-Safe Fork`（`prepareCacheSafeFork` / `SubagentRequest.cacheSafeFork`，同根只读继承父级 `promptMessages` 静态 `system`）；`sameJsonValue` 完成去重。
- **仍处 `planned`（尚未实施，按 2026-11-28 决定 70 校准）**：
  - **窗口 A 剩余（并入 [`slimming-batch-113.md`](./slimming-batch-113.md) 在消费 App 第 `113-7` 批一次换包落地）**：A1 其余项（HTTP 400/413/422 闭集零泄密 `providerReason` 救活溢出压缩 `D-36` + 全非 2xx cancel、60s `connectTimeoutMs` 收头撤销切空闲超时 `B-17`、双 Host `background` 输出与退出回执分离 `B-21`、24.85 天定时器溢出 `B-20` 与 3 处 `kernel/redact` 脱敏）、A2 其余 4 项非缓存协议项、A3（`edit` `$` 防损坏与 `replaceAll` `B-18`、`session/core/run.ts` 区分状态边界落盘与流式合并块追加写热路径 `D-62` + `node-storage.commit()` 单条失效 `B-22`），以及原 A4 中的控制面/钩子/Tauri 真实缺陷修复（**原 A4 过激熔断器按 `D-32` 彻底删除，连同 `circuit-breaker*.test.ts` 一并移除**）。
  - **窗口 B 剩余**：`openai-responses` 协议适配器、DeepSeek `reasoning_content` 工具轮回放、系统工具 6–8 核心+场景扩展与隐藏 `bounded-script` / 开放 `pinnedToolNames` / `apply_patch` / `read-resource` / `grep-resource` / 80% 资源池自动 GC / 修 `ToolInvoker.invokeAll` 并行波与强 `code-mode`（`D-51`/`D-63`）、持久化跨轮 `compaction-checkpoint`、Clean Handoff 与会话树父指针、`SKILL.md` Frontmatter、`FrozenCharacter.model` 路由、4 零触发 Hook、`probeModel` 脱钩预算 + `cacheRead` 折算 + `priceEstimator`（`D-50`）、独占本机记忆写代数缓存 `<5ms` + 坏行隔离 + 轻量观测（`D-64`）。
  - **窗口 C 全部（按 `D-28` 校准）**：双平台 OS 沙箱（缺沙箱诚实醒目标注并允许用户知情确认放行）、断网零代理 + 联网 Host CONNECT 域控隧道（带常用开发包源预设并兼容本机 VPN / Fake-IP）、Tauri `"hook"` 独立通道与滑动窗口背压。

### 窗口 A：P0 止血包（并入消费 App 第 `113-7` 批唯一换包，免除 `91-2` 重复换包）

| 子项 | 内容（含红队护栏与决定 70 校准） | 落点模块（唯一 owner） |
| --- | --- | --- |
| A1 · 4 大红队 P0 暗伤、HTTP 400 `providerReason`（`D-36`）与 3 处脱敏修复 | ① **HTTP 400/413/422 闭集零泄密 `providerReason`（`D-36`）**：在 Host 内读 ≤4 KiB 分类为闭集 `details.providerReason`（`context-overflow` / `quota-exceeded` / `model-not-found` / `param-unsupported` / `auth-invalid`），**严禁把原始 400 正文放入 `safeMessage`**，保持 `MODEL_HTTP_ERROR` 与固定脱敏文案（保 `session-error-status.live.test.ts:40`），救活 `isContextOverflow()` 自动溢出压缩，全非 2xx 调 `response.body?.cancel()`，SSE 200 错误帧同源分类；② `connectTimeoutMs` 收到响应头即 `clearTimeout` 切空闲超时 + Tauri 脱离整请求 timeout + `AbortSignal` 退避（`B-17`）；③ **（Node + Tauri 出网体释放与 `useTokens` 清理已于 #145 落地；补双 Host `background` 输出与退出回执分离保护未读句柄 `B-21`）**；④ `queue.ts:349` 修 `rearm(Math.max(nowMs, await deps.now()))` + `kernel/core/` 抽 `armBoundedTimeout` 修 3 处 24.85 天溢出与指数退避（`B-20`）；⑤ `ui-control/core/surface.ts:491`、`data-source/core/registry.ts:212`、`mcp/core/invoke.ts:92` 统一走 `kernel/redact` 高置信真密钥脱敏 | `host/`、`kernel/`、`orchestration/`、`effect-policy/`、`context/`、`ui-control/`、`data-source/`、`mcp/`、`crates/prologue-host-tauri/` |
| A2 · KV-Cache 与多厂商协议止血 | 缓存指纹、开场附件锚定、Anthropic ≤4 断点、`MODEL_OUTPUT_TRUNCATED`、`cacheRead`/`cacheWrite` 记账与 OpenAI opt-in `includeUsage` 已于 #142–#146 落地；窗口 A 剩余 4 项非缓存协议项（双协议 `thinking`/`reasoningEffort` 开启时剥离 `temperature`、OpenAI 推理模型 `max_completion_tokens`、Anthropic `{ type: "enabled", budget_tokens }`、`PROVIDER_SAYS_RETRY` 补 `529`/`500`）与 `HP-01`（零参数工具不再误判 `MODEL_OUTPUT_TRUNCATED`）同步收齐 | `agent/`、`context/`、`model/` |
| A3 · `edit` 安全修复与流式追加写热路径（`D-62` · `113-7` 唯一换包） | `workspace/` `edit` 改为 `slice()`/`split().join()` 免疫 `$&`/`$1`/`$$`/`$'` 损坏，新增 `replaceAll?: boolean`，非 `replaceAll` 多处命中报精确行号（`B-18`）；`session/core/run.ts` 区分**状态边界事件**（审批、派发、终态，必须确认落盘）与**流式 `text-delta`/`reasoning-delta`**（先实时推订阅方支撑消费 App 60 FPS，后台按时间/边界合并块走 `host/log` O(1) 追加写热路径，`D-62`），`node-storage.commit()` 精准失效单条 `(kind, id)` 缓存不再清全库（`B-22`），并增加 `consumedInjectionIds` 缓存；本项随 [`slimming-batch-113.md`](./slimming-batch-113.md) 在消费 App 第 `113-7` 批**唯一一次换包**落地，`91-2` 零重复换包 | `workspace/`、`session/`、`tool/`、`host/` |
| ~~A4 · 过激熔断器（已按 `D-32` 彻底删除）~~ & 控制面/Tauri 真缺陷修复 | **已按 `D-32` 彻底删除原 A4 滑动窗口/N-步循环熔断器方案及现役 `circuit-breaker.test.ts` / `circuit-breaker.live.test.ts`**（不再用无结果哈希或过猛规则误杀 `edit → test → fix` 调试循环）。仅保留原 A4 中的真实缺陷修复并归入 [`slimming-batch-113.md`](./slimming-batch-113.md)：修 `ToolInvoker` `origin`/`safe-read` `fireAfter`/`fireObserved`、`subagent-start`、`turnResampled`、`contextRemaining`、`rewinds`、`forkSession` 摘要、`surfaces.ts:463` 真实凭据列表、彻底隐藏/移除未实现 `bounded-script`、`sleepUnlessCancelled` 监听 `AbortSignal`、`skills.snapshot()` COW、`oauth-node.ts` 持久化 `refresh_token` 与端口 `:0`、`UTF8_ENCODER` 单例；Tauri Host 修 `/tmp`、`use_tokens`、`x-goog-api-key`、删 `.no_proxy()`（`HP-26`）与放行回环无密码 Ollama（`D-53`） | `agent/`、`session/`、`orchestration/`、`hooks/`、`skill/`、`tool/`、`composition/`、`host/`、`crates/prologue-host-tauri/` |

### 窗口 B：Harness 核心升级包（对接消费 App 第 62 批）

| 子项 | 内容（含决定 70 校准） | 落点模块（唯一 owner） |
| --- | --- | --- |
| B1 · Two-Zone `system` 与协议栈扩展 | **Two-Zone `system`**（静态缓存区 + 动态非缓存区，两区均保持 `instruction` 信任级别；Anthropic 仅在静态区打 `cache_control`、动态区不打断点；非 system `zone` 交由 TypeScript 编译期约束，运行期宽松忽略不硬抛）；子代理 `heldStepNote` 已迁入 Dynamic `system`；新增内置 `openai-responses` 协议适配器（`/v1/responses`、Reasoning Summary、可选 `/responses/compact`）；DeepSeek / OpenAI 兼容端点开启同模型工具轮 `reasoning_content` 回放；Anthropic 补 `output_config`/`structuredOutput`/`parallelToolCalls`、`tools` 尾项缓存断点与按需 `defer_loading`；全部出网 JSON 走**确定性键序序列化**且 `dynamicTools` 确定性排序 | `model/`、`context/`、`composition/`、`tool/` |
| B2 · 精简核心工具面、`D-51`、`invokeAll` 并行波（`D-63`）与 `code-mode` | **按 `D-51` 拆分系统工具面**：拆为 **6–8 核心必带工具 + 按场景按需扩展**，彻底隐藏/移除未实现 `bounded-script`，开放 **`pinnedToolNames`** 常驻高频业务工具；**按 `A-01`/`D-53` 彻底删除无权威 `acknowledge-inputs` 提醒与工具**；新增 `apply_patch` 多段原子编辑、**`read-resource`/`grep-resource`** 按需检索溢出 `ResourceStore` 并落实 **80% 资源池自动 GC**，解除 Host 64 KiB 进程输出硬销毁（改为留头+尾 `T-05`）；**按 `D-63` 修通 `ToolInvoker.invokeAll()`**（真并发池分批限流、单错不连坐、透传 `onAwaiting`/`onAwaitingInput`/`onAwaitingInputClosed`/`signal` 及查 `input.allowed` 锁表）并接入 Agent Loop，对只读及无冲突自动放行写工具并行执行按原序回填观察；**按 `D-51` 强化 `code-mode.ts`** 纯数据只读算子（结构化 JSON 步骤传值、`jsonPath`/`filter`/`map`/`slice`/`parallel` 与行切分） | `tool/`、`workspace/`、`resource/`、`agent/`、`host/`、`composition/` |
| B3 · 长会话、阶梯微压与会话树 | 持久化跨轮 `compaction-checkpoint`（动态窗口 70–80%，保留失败工具轨迹；微压缩分批阶梯触发、同步清理旧 `imageRef` 且 `visibleTokens` 测 `sentHistory`）；引入 Amp 风格显式 Clean Handoff 原语与轻量会话树父指针（`parentRunId`/`anchorSeq`）；支持 `effect-approval`/`sleep` 优雅停泊与 `answerAndContinue()` 一键续跑（`D-49`）、`control.steer` 三档（`interrupt`/`next-boundary`/`after-run`）；接线 `handoff.ts` `filterHistory` 并晋升出 `EXPERIMENTAL`；`leave-plan` 仅在 `AgentLoop` 等待防死锁且可同时授写许可（`D-47`） | `context/`、`session/`、`agent/`、`composition/` |
| B4 · `D-50` 预算重构、`D-64` 本地快记忆与观测、Skill / 编排 / Hook 收敛 | **按 `D-50` 重构预算与计费**：**`probeModel` 彻底脱钩业务预算门**（永不受 `tokenBudget` 拦截，5 付费面 `usage.assertCanDispatch()` 仅覆盖真实业务调用）；**`cacheRead` 独立计量或按折算权重计费**（不 1:1 惩罚开缓存）；提供可选 **`priceEstimator`** 与开跑期提示（不再在内置 Adapter 缺价目表时第 2 轮必杀 Run）；**按 `D-64` 提速本地记忆与观测**：独占本机记忆长连接 + 单调写代数缓存（`<5ms`）+ 坏行隔离不锁全局 + 轻量前缀去重观测，并保留 `AuthenticatedEnvelopes` LRU 与按 `scope` 区间列行；`SKILL.md` YAML Frontmatter 解析、内联正文独立上下文通道与 `skill-invoked` 事件；启用 `FrozenCharacter.model` 路由（含 `prefer` 回落）与只读子代理免上板 **Cache-Safe Fork**；补齐 4 个零触发 Hook（`tool-failed` 叠加 `tool-after(ok:false)`、`session-start`/`session-end`/`session-stop-failed`，事后观测 Hook 默认异步非阻塞 `D-52`）；`speech`/`search` 走 `createModelResponses`、`runtimeProbeModel` 走协议槽补 `anthropic-version`；`ModelRequestObserved` 标量观测已落地；`structured.ts` 支持标准 JSON Schema 与 ```` ```json ```` 围栏、支持内联 `persona`（`D-48`）；仓内安全去重（`sameJsonValue`/`optionalPreviewId`/修正 `sniffMediaType` `.m4a` 等） | `memory/`、`host/`、`skill/`、`character/`、`orchestration/`、`hooks/`、`model/`、`effect-policy/`、`observability/`、`composition/`、`runtime/` |

### 窗口 C：OS 级真沙箱与原生通道（对接消费 App 第 65 批 · 按 `D-28` 校准）

| 子项 | 内容（按 `D-28` 务实边界） | 落点模块（唯一 owner） |
| --- | --- | --- |
| C1 · 双平台 OS 沙箱与知情自愿放行（`D-28`） | macOS Seatbelt（`sandbox-exec`）与 Linux Bubblewrap（`bwrap`）/`seccomp` 同步落地，在支持平台替换 Node Host 与 Rust/Tauri Host 的 `sandbox: "absent"`，确保 Linux CI 可运行真实 OS 沙箱越界拒绝测试；**当运行环境缺少或无法启用 OS 沙箱时，诚实报告 `sandbox: "absent"` 并由消费 App 醒目标注风险，允许用户知情自愿确认后放行（禁止静默无提示降级，也禁止永久硬锁死）**；Windows Job Object 与干净包 `.d.ts` `tsc --noEmit` 紧随补齐 | `host/`、`effect-policy/`、`crates/prologue-host-tauri/` |
| C2 · 断网零代理与联网 CONNECT 域控隧道（`D-28`） | **断网模式零代理**（直接断网零常驻代理开销）；**联网模式**在 Host 层提供本地 CONNECT 域控隧道，按授权域名白名单放行子进程出站请求，内置常用开发包源预设（npm / PyPI / crates.io / Go / GitHub 等）且**兼容本机 VPN / Fake-IP（保留 `198.18.0.0/15` 等虚拟地址段，支持系统代理不误杀正常代理流量）**，同时继续硬拦云元数据 `169.254.169.254` 与 DNS 重绑定 | `host/`、`effect-policy/`、`crates/prologue-host-tauri/` |
| C3 · 原生通道与滑动窗口背压 | Tauri 增设独立 `"hook"` 通道并将交互进程 `BoundedStream` 升级为滑动消费环形缓冲与流式背压（根除 64 KiB 生命周期硬顶 `HP-27`），避免大输出撑爆 IPC 缓冲或杀死 stdio MCP | `host/`、`crates/prologue-host-tauri/` |

## 4. 四层边界拆分（对齐 `AGENTS.md` §3.7）

1. **硬边界（不可配、不可插件关掉）**：密钥仍留在原生 Host 不进 JS 域（且 `cancel()` 必清 `useTokens`、脱敏必走 `kernel/redact`、HTTP 400 原始正文不进 `safeMessage`，仅输出闭集零泄密 `providerReason`）；副作用单链与 `effect-policy` 门控不变；并行波 `lockOn` 写路径互斥不变；真截断工具 JSON 必拒执行（合法空参数 `{}` 放行）；`edit` 唯一性冲突必拒落盘并报精确行号；OS 沙箱与本地出站域控在 Host 侧最终强制（缺沙箱时须显式知情确认，绝不静默降级）；`code-mode` 与资源读取不得越出授权根；`usage.assertCanDispatch()` 覆盖全部真实业务付费面（`probeModel` 脱钩不误拦）。
2. **插件 / 可装配（槽实现）**：`openai-responses` 作为内置 `model-protocol` adapter 挂入现有槽（消费 App 仍可覆盖或扩展）；`context-compaction`、`document-parser`、`guardrail` 保持完全可替换，同时按 `D-46` 提供**可选官方标准默认件包**（显式设 `disabled` 时仍零调用不回落）；`exporter` 槽不变。
3. **App 可配置**：各模块阈值仍按 `config.<module>` 分组（`model` 的 `promptCache` / `includeUsage` / `reasoning` / `priceEstimator`、`context` 的压缩窗口比例与微压缩步长、`tool` 的 `pinnedToolNames` / `defer_loading` / `maxTimeoutMs` 与每工具观察上限、`orchestration` 的子代理模型路由、`memory` 的 LRU 与写代数缓存），不向 `createRuntime` 顶层堆砌新旋钮；超限默认安全夹紧（`D-50`）。
4. **终端用户可调**：是否启用 Clean Handoff、缺 OS 沙箱时的知情自愿放行、联网开发包源预设、模型选择与审批确认归消费 App 界面，SDK 只消费已冻结输入并发射脱敏事件与回执。

## 5. 不包含项与工程红线

- 尚未实施的 `planned` 子项不提前勾 `[x]`，开工前须另立独立 `active` 短合同；已落地子集见上方「当前落地状态」。
- 不新增第 30 个 SDK 模块，不为消费 App 的特定产品概念在 Prologue 内核增加业务分支。
- **真实架构与类型护栏（`D-59`，已废除机械行数硬锁）**：遵循 [`AGENTS.md`](../../AGENTS.md) §6.12，**不再使用 `scripts/quality-ratchet.mjs` 的 800/150/300 行机械行数棘轮与 `packages/sdk/test/live-tree.test.ts` 的 `composition/core` 40 文件 / 13,500 行机械上限**；改为守住真正防退化的架构与安全不变量——跨模块禁 deep import、层依赖方向、Tarjan SCC 无环、领域层确定性时钟/随机源、Host 副作用单链（`host-call-sites.test.ts`）、TS↔Rust 双向契约（`tauri-contract.test.ts` 与 Rust `cargo fmt/clippy/test`）、唯一公开 API 快照（`scripts/public-api.mjs`）以及增量改动文件上的类型安全计数（`explicit-any` / `as unknown as` / `@ts-ignore`）。
- 不以内存假 Host 或字符串匹配测试替代真实 Node / Tauri Host 验证；窗口 C 在 macOS 与 Linux 分别要求真实的进程越界与断网拒绝证据。

## 6. 正常、失败、取消与恢复预期

- **窗口 A**：流式中断／取消后，状态边界事件确保已确认终态与审批等待点可重启恢复、不丢终态且不乱序，流式文本增量通过 `host/log` 合并块追加写热路径（`D-62`）低延迟推送；HTTP 400 上下文溢出在 Host 内分类为闭集零泄密 `details.providerReason`（`D-36`），不泄原始响应体、无连接泄漏且正常触发自动溢出压缩；`cancel()` 立即清除明文 `useTokens` 且 `prepare→cancel→execute` 保持返回 `"cancelled"`；真截断工具 JSON 返回稳定错误码并零副作用；`edit` 免疫 `$&`/`$1`/`$$` 损坏，多重命中或无命中返回带精确行号的清晰诊断不改写文件。
- **窗口 B**：`openai-responses` 断流、取消与未知状态沿既有 `model` 终态与用量收口规则处理；持久化压缩检查点写入失败或取消时不提交且不破坏原历史，窗口尚能容纳时压缩偶发抖动默认不杀 Run（`D-46`）；Clean Handoff 显式生成带父指针的新会话基线，原会话历史完整保留；并行波按 `lockOn` 并发执行只读及无冲突自动放行写工具（`D-63`），任一步普通失败仅返回该条错误观察不连坐取消无关工具，不自动重放不可核实外部写副作用。
- **窗口 C（按 `D-28` 校准）**：OS 沙箱探测缺失或不可用时，Host 诚实报告 `sandbox: "absent"`，由消费 App 醒目标注风险并**允许用户知情自愿确认后放行**（既不静默降级，也不永久硬锁死）；断网模式零代理；联网模式经 Host 本地 CONNECT 隧道按授权域名与常用开发包源预设放行，并兼容本机 VPN / Fake-IP；沙箱或出站代理拒绝返回可区分的稳定拒绝码，且无残余孤儿进程。

## 7. 验证命令与完成标准（各窗口开工时执行）

每个窗口单独进入 `active` 后，完成前须全部满足：

1. TypeScript 类型检查、单测、真实架构守卫测试（精简后的 `test/live-tree.test.ts` + `host-call-sites.test.ts`）、增量类型安全检查（改造后的 `scripts/quality-ratchet.mjs`）、`cargo fmt/clippy/test` + `tauri-contract.test.ts` 与文档链接检查（`node scripts/check-doc-links.mjs`）全绿。
2. 独立干净包（`scripts/clean-consumer.mjs` 唯一一次 `pnpm pack` 安装验证）+ 真实 Node Host（以及涉及原生桥接／沙箱的 Rust/Tauri Host）live 测试通过；缺 Key 或缺平台环境须如实标注「未跑」，不得跳过冒充通过。
3. 唯一公开 API 快照（`scripts/public-api.mjs`）与相关模块 README 的「可配与可换」同步更新；窗口 A 随 [`slimming-batch-113.md`](./slimming-batch-113.md) 在消费 App Molis Work 第 `113-7` 批唯一换包窗口完成消费端回归验收。
