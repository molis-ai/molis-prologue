# model

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/model/`](../../../../docs/product/requirements/kernel/model.md)
> 进入队列：第 4 段

## 唯一职责

对一个已解析的模型目标准备、发出、收流、结束或失败。协议翻译、模型目录、Prompt cache、用量账。

## 不拥有

`prompt.atMs` 仍表示该事件在本 Run 的时刻；有身份输入的可选 `acceptedAtMs` 由 Session/Runtime 接受主人写入，表示原件首次接受时间，跨 Run 不重新生成。事件读取与导入校验保留该有限数字字段；缺字段的旧 carried 事件不推断原时间，普通开场不因此获得输入原件身份。

不持有密钥（Host 在最后边界注入），不拥有 Run 状态，不做协议探测或失败换格式。

目录登记和 Run 启动使用相同的端点形状合同：HTTPS 或本机回环 HTTP。Host 的回环主机判断经模块窄口复用，登记通过不授予网络权限；真实调用仍由 Host 逐跳检查（127 前缀域名不是回环 IP）。

公开协议缝使用的 `ToolSpec`、`WireMessage` 与 `ProtocolAdapter` 一同经模块 API 和 SDK 根入口提供类型；消费者无需深导入才能声明规范工具和消息。它们是已有协议合同的命名类型，不是原始 Provider 帧读取入口。

有输入身份的 app prompt 可保留 `original: { text, source: "person" }`，仅作原件投影；普通 opening 和 peer 不可伪造原件身份。输入身份主人统一校验、固定与指纹化该字段；模型协议仍只消费外层正文，原件不另加到请求。来源声明不等于授权；持久格式与导入由 [`session`](../session/README.md) 负责。

## 可配与可换

`prompt.injection` 只关联原 Envelope；必须是 user 线路上的 peer 数据。事件形状不授予消费权，归属、原正文和原子消费由 Session 原进度写入口核验。

结构化四档 `none | native | local | auto`：`none` 忽略 `schema`；`auto` 协议支持原生就走原生、否则本地校验；`native` 在不支持的协议上发出前失败；OpenAI 兼容线 `strict` 默认 `false`（`StructuredRequest.strict` 打开）。`JsonSchema` 是标准 JSON Schema：本地只验 `type` / `properties` / `required` / `items` / `enum` / `anyOf` 与界限，其余关键字原样透传、本地跳过；没声明的属性不算违规；发出前只拒不是对象或嵌套超过 64 层的 schema。`local` 档先剥整份 ```` ```json ```` 围栏。

单次调用可带 `StartRunInput.tools`（只声明、不执行）：配 `params.toolChoice: "required"` 和唯一一个工具就是强制工具答案路径，两条内置协议线都送出工具与强制选择；调用进账为 `tool-call`，完成时按声明核（`TOOL_UNKNOWN` / `TOOL_ARGUMENTS_INVALID`，调用不丢）。Agent 跑不收这个字段。见 [结构化输出](../../../../docs/product/requirements/kernel/model/structured-output.md)。

持久化事件读回（`isModelEvent`）宽容忽略未知扩展键，只核声明字段；输入快照（`snapshotInput`）接受任意对象，`key` / `about` 仍须是一个寻址片段（`key` 是幂等地址，落盘读回按同一条规则核），`original` 上的未知键忽略。

`decodeJsonOutput` 只解码 JSON 语法；围栏容忍由调用方显式选择。它返回可区分的成功/失败，不能代替 schema 或领域校验。Function 和 Model 使用同一格式解码入口，外部领域校验继续由 Function validators 或消费 App 执行。

普通 Session Run 在发布 `completed` 前执行所声明的结构校验；失败保持本次已发生的用量，终态为 `failed`，不自动纠正或重试。schema 档位与约束由 App 按次传入，领域有效性不属于 Model。

- **槽（可换执行逻辑）：** `model-protocol`——协议翻译：请求体与流解析。内置实现在 `plugin/`。
  - **可用性：** `model-protocol` ✅ 已建（`slots["model-protocol"].impl`，自带的盖掉同名内置）。完整槽位状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)。
- **可配（`config.<模块>`）：** `defaults.retry`（含 `maxUnansweredAttempts`：连接断时一个回答字节都没收到的那一类一共最多发几次，默认 2、不超过 `maxAttempts`；对方可能已计费，所以取小）、超时三档、`config.model.timeoutMs`（每次调用默认等多久，默认 180 秒，「连上」与「帧间静默」两张表的缺省、不是整条流总时长；同一目标只在剩余时间足够时安排自动重试；按次显式给的 `timeoutMs` 盖它）、`config.model.tokenBudget`、`config.model.reasoningEffort`（推理力度默认档，显式 `params.reasoningEffort` 盖它）、`config.model.includeUsage`（opt-in 流式用量上报默认开关，按实际命中协议能力生效，显式 `params.includeUsage` 盖它）、`config.model.probeMaxTokens`（连通探测的输出上限，默认 `DEFAULT_PROBE_MAX_TOKENS` = 16；协议 adapter 的 `supports` 里没有 `maxOutputTokens` 时探测不带它。探测的请求体、鉴权方式、额外头都由这条协议装上的 adapter 给，等多久跟真调用同一张表 `config.model.timeoutMs`，App 自带的 Gemini / Ollama 那类线照样探得通）、`config.model.maxOutputTokens`（每次调用默认的输出上限，按次显式给的盖它；都没给时 Anthropic 线发 4096、OpenAI 兼容线不发）、`config.model.images`（出图收几张、单张多大，改图的输入图同一单张上限）、备选链。合成语音收多大跟 `config.resource.publish.maxBytes` 走。一次请求的体积、一次念多少字、一次出几张不在 SDK 卡，归对方。
- **不可配（硬边界）：** 旋钮闭集：协议不支持调用方显式给的哪个就在发出前失败，不静默降级（默认档不带给不认它的协议，不算降级）；双协议在 `max-tokens` 截断且工具参数 JSON 不可修复时统一以 `MODEL_OUTPUT_TRUNCATED` 失败并零次发出 `tool-call`（可修复的工具参数 JSON 在双协议上统一经 `repairArguments` 解析）；**多图顺序与无前缀碰撞占位符**：`openai-compatible` 与 `anthropic-compatible` 将图片写入用户消息时整体保持调用方顺序（一次 `unshift(...images)`，绝不逐项反转），`bindAttachments` 使用带结尾定界的 `PROLOGUE-ATTACHMENT-<nonce>-<index>-END` 格式，杜绝 ≥11 张图时索引 `1` 命中 `10..19` 导致 `spliceAttachments` 报 `MODEL_NETWORK_FAILED`。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 一次调用中的每次发送

[`sendModelAttempts`](core/attempts.ts) 为普通 Run 和内置 Agent 统一执行[重试](../../../../docs/product/requirements/kernel/model/retry.md)与[备选链](../../../../docs/product/requirements/kernel/model/fallback.md)。原目标重试复用相同的请求体和未接收字节的解析器。切换时重选协议、参数、模型、缓存和凭据。每次都新建 Host 句柄，复核预算与派发权限。只要收到过回答字节，就不再自动发送。

Host 返回 `completed` 时，解析器会交出已收完整的最后一个工具调用。如果 Run 此时已经取消，该次派发仍按 `cancelled` 结算一次。Host 返回 `cancelled` 时，解析器丢弃尚未确认的调用。

`createRuntime({ modelAnswers })` 让 App 点名读自己网关的响应头和错误字段，并决定一次拒绝能不能再发、等多久（[重试](../../../../docs/product/requirements/kernel/model/retry.md)）。它对这个 Runtime 的每一次模型调用生效：Agent 各轮、单次 Run、摘要和子任务。

`createNodeHost({ beforeModelDispatch })` 可核准每次发送。首次、重试、换目标分别传 `first`、`retry`、`fallback`。App 可据 `target` 与 `previousFailure` 抛错或拒绝 Promise，SDK 以 `EFFECT_NOT_AUTHORIZED` 结束。核准须在连接时限内即时完成，需要人做决定时由 App 提前取得授权。Tauri 暂无此钩子，详见 [Host](../host/README.md#模型派发前的核准)。无备用配置就不会换目标，无新插件槽或业务限额。

以 `usage-recorded.callId` 为键。其 `attempt` 记录目标、服务方报告的模型（如有）、顺序号、种类和结果。失败携带 `code`、可选 `status`（仅 400 到 599 的整数）、`retryable`、`dispatched`、`unanswered`。服务方标注可手动重试也不解除已收到字节的限制。未派出没有回执。备选目标准备失败后若重试派出，`fallback.callId` 对应该目标首次实际派出的回执。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

**这一册装着四种 adapter，它们是平级的。**

- `core/adapter.ts` — 语言模型那种。消息是 `{ role, text }`，解析器一段段收**字符串**，用量按 token 记。
- `core/image.ts` — 出图那种。请求是一句话加几张图，响应是一堆**字节**，按张计费。
- `core/speech.ts` — 说话和听写那两种。说话回一段音频（**按字节收**），听写收一段音频回一份 JSON，按字符或按秒计费。

合成一份的代价是具体的：把图像分支撑进上面那份，文字那条主路从此一直背着它。所以是同一册里的**另外几种**——共用凭据只进不出那条路、`model` 通道那道出网门、用量账本和「按协议名选，选不到就失败」；几张登记表**各自独立**，同名不冲突。

说话和听写**也彼此独立**：两样常常不是同一家（有的服务只听写，有的只说话），合成一张表的话，只干一样的那家得给另一半写两个「调了就抛」的方法——而那种方法在类型上看起来是有的。

合成那条路要 Host 那道门**按字节交**（`onBytes`）：裸音频 UTF-8 解不出来，而一份解码过的音频不是一份坏掉的音频，它是一份别的东西。那条路是这一刀加上去的，见 [出网](../../../../docs/product/requirements/modules/host/network.md)。

`plugin/multipart.ts` 是改图和听写共用的表单拼法——两边都要把一段二进制和几个文本字段一起发上去，而这件事只有一种拼法，尤其是那个**按内容挑分隔串**的坑：固定分隔串在二进制上随机撞上的概率不是零，撞上那一次请求体会从中间裂开。

出图、说话、听写的**能力**在这儿，**接线**在装配根（`runtime.images` / `runtime.speech`），给模型的那几个**按钮**在 Tool 的闭集里（`generate-image` / `speak` / `transcribe`）。三样分开的理由是 App 不起 Agent 也要拿得到——参照物里 Codex / Grok Build / OpenAI Agents JS 都只做了那个按钮，于是他们的 App 想要一张图，得先假装派一个 Agent 出来。

## 旧实现做过什么（行为参考）

下面是 `model` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **凭证只写。** 创建/替换把 SecretIngress 交给 Host；inspect 只能看到 provider、标签和状态（ready / reauth_required / unavailable / deleted），看不到明文。轮换和删除有独立阶段，删完要能证明 keyDestroyed。
- **这次用哪台模型。** resolution 可以指定模型或按 purpose 绑，会冻住目录快照和凭证状态；凭证要重登就不能假装还能调。
- **先准备，再让 Host 发网。** prepare 把路由、鉴权方案、头、请求体收成 digest 和 dispatch 意图。Host 用 use token 去发，不把 Key 带回 JS。可以 inspect 进行到哪、可以 cancel。
- **协议 adapter 不是平台 SDK。** 把内部规范请求/事件翻成线上格式（流式文本、工具调用、失败）。用户显式选协议。
- **用量分两路。** provider 上报与本地估算；对不上就记 unknown 原因，**不编数字**。一次调用可以冻住工具表，避免跑到一半工具清单变了。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。


## Tool identity on the model wire

Canonical tool names belong to the SDK tool catalog and remain in permission checks, effects and session events. A protocol adapter may supply a per-request `mapToolNames` mapping. `prepareWire` uses that same mapping for declarations, canonical history and decoded model calls; only tools advertised in the current request may be returned as calls: the ones it declares, and the deferred ones it lists by name without their shape (`listedTools`, the names in `find-tools`' description), which are accepted under their canonical name as well. Built-in adapters opt into their Provider's portable naming format; replacing an adapter under the same protocol name does not opt the replacement in. Name maps are transient protocol data, never another catalog or persisted identity.

This extends the existing `model-protocol` slot, without a new slot or App naming setting. Tool identity, permission intersection and the existing execution chain remain hard boundaries.

## 显式思考与原生续接

ModelParams 的 thinking 是显式闭集参数（`adaptive` / `disabled` / `{ type: "enabled", budgetTokens }`）；协议未声明支持或预算不是正整数则发出前失败。`anthropic-compatible` 收到给定预算时发 `{ type: "enabled", budget_tokens }`：预算不低于协议下限 1024；给了 `maxOutputTokens` 就**不越过它**——预算不够小就压到 `maxOutputTokens - 1`，只有 `maxOutputTokens` 本身不超过 1024 时才把 `max_tokens` 提到 1025 这一最小合法值；没给就是预算 + 默认上限。始终 `max_tokens > budget_tokens`；开了思考（`enabled` / `adaptive`）时剥掉对方不认的 `temperature`。`openai-compatible` 只声明 `thinkingOff`：`disabled` 发成 `thinking: { type: "disabled" }`，另外两档发出前失败。`disabled` 只对本次目标有效，换目标时不带过去（`paramsForTarget`）。

原生响应块通过可选的类型化解析器窄口仅供同 Run 续接，保留原顺序与签名，不能写成普通正文或公开 unknown 帧；换目标不能冒充该目标原生内容。

## 推理模型族与拒绝归类

- `openai-compatible` 对 OpenAI 推理族（`o1` / `o3` / `o4` 含后缀、`gpt-5*`，网关前缀如 `openai/` 同认）把 `maxOutputTokens` 发成 `max_completion_tokens`，其余模型仍是 `max_tokens`；推理族开了 `reasoningEffort` 时剥掉 `temperature`。只按这几个族名认，不按别家兼容模型去猜；未知兼容模型的参数回落未做（Host 已把这类 400 归为 `providerReason: "param-unsupported"`，回落另起一刀）。
- 推理增量除 `reasoning_content` / `reasoning` 外也读 OpenRouter 一类网关的 `delta.reasoning_details`（`reasoning.text` / `reasoning.summary`）；非空字符串字段在时不读数组以免双份（空串不算给了），只有加密推理的帧不报 `unknown`。
- 流里的错误帧（两条协议线）与 Host 的 HTTP 拒绝同一套归类，错误只带闭集 `providerReason`，帧原文不进消息；对方报的错误类型是忙 / 限流（`overloaded_error`、`rate_limit_error` 一类）时另标 `retryable: true`，供 App 给人一个手动重试（自动重试仍归重试策略）。
- 正文开头的 `<think>` 前导空白、换行跳过再判。
- `config.model.reasoningEffort` / `includeUsage` 这类**默认档**只带给认它的协议（`modelDefaultsFor`）；显式给的旋钮仍发出前预检。

## 命令回执消费

Agent 的公开事件可附带工具结果 `outcome`（`returned` / `failed`）和安全 `errorCode`；字段缺失的旧记录不证明成功。`command-receipt` 只携带 `callId`、`commandId`、`effectRef` 与固定 Resource 引用，正文不进入事件。

## Prompt KV-Cache、Two-Zone `system` 与确定性序列化

- 工具结果附图时，Anthropic 在对应的 `tool_result.content` 里发送图片。OpenAI 兼容协议先写完同一轮的全部工具消息，随后用一条用户消息按调用编号附图。用户自己上传的图片仍绑定到原始任务消息。
- **硬边界**：`ModelMessage.zone`（`"static" | "dynamic"`）只区分缓存稳定性，不改变 `trust`（两区均为 `instruction`）；只在 `system` 消息上算数（`systemZoneOf`）：认不出的值按静态，`user` / `assistant` 上带的忽略、不进线上请求、不报错；`start.attachments` 通过 `attachHere` 永久锚定在原始 `user` 任务消息上，不漂移至尾部数据块、`tool_result` 或 steer；Anthropic `cache_control` 严格 ≤4 断点且默认 `{ type: "ephemeral" }`（禁默认 `ttl: "1h"`），工具表尾项与静态 `system` 块挂断点、动态 `system` 块不挂断点；Anthropic 与 OpenAI 在 `max-tokens` 截断且工具参数 JSON 不可修复时统一报 `MODEL_OUTPUT_TRUNCATED` 并零次发出 `tool-call`（可修复工具参数 JSON 统一走 `repairArguments`）；`UsageLedger` / `RunBudget` 计入 `cacheRead`/`cacheWrite`（OpenAI `promptIncludesCache: true` 时不重复计 `cacheRead`）；出网 JSON 统一走 `stableStringify` 确定性键序序列化。
- **App 可配置（按请求）**：`params.dynamicSystem: "before-task"` 把每轮会变的指令排到对话后面、这一轮任务前面（`openai-compatible`、`openai-responses`）。按原样前缀做缓存的服务，会变的字排在对话前面时，每开一轮就要把前面的对话按原价再读一遍。默认不变，因为有的模板只收第一条系统消息；App 认得那家服务收得下才开。
- **可装配与可配置**：协议适配器仍经既有 `model-protocol` 槽注入；OpenAI `stream_options.include_usage` 为 opt-in 旋钮（`params.includeUsage` 或 `config.model.includeUsage`），`openai-compatible` 保持 `supportsPromptCache: false` 且不无条件发 `prompt_cache_key`。完整协议需求见 [`docs/product/requirements/kernel/model/prompt-cache.md`](../../../../docs/product/requirements/kernel/model/prompt-cache.md)。

## Responses 的装配与续接

选择 `protocol: "openai-responses"`，传完整 endpoint。默认使用无状态请求，App 可用 `params.reasoningSummary` 和 `params.compactThresholdTokens` 启用端点支持的能力。结构化走 text.format，调用工具与图片结果通过 call_id 对应。模型协议槽负责线上的编码、完整性与用量解析。模型选择与端点能力归 App，授权与派发归 Host。这一协议只有本次运行内同一目标能得到原生续接材料，公开回执不带推理密文。缺终态或参数不全返回失败，无可执行调用。

在要求回传 reasoning_content 的 Chat 兼容端点，App 传 params.reasoningReplay 为 true。显式 false 只丢弃该私有字段。同协议换目标时仍按私有处理，回传仅对本次主目标有效，显式请求不支持的能力会在出网前失败。返回的私有字段跟着它那一段回复走，不调工具的回复也带，同一条会话的下一跑接着带，只在内存里（见[协议分册](../../../../docs/product/requirements/kernel/model/protocol.md#同目标原生响应续接)）。不按厂商、模型名或地址自动开启。正常公开的推理摘要与正文仍分开。

Messages 原生结构化走 output_config.format，和推理力度共同编码。App 可用 parallelToolCalls 控制 tool_choice.disable_parallel_tool_use。未指定不加该字段，禁用工具时不设置并行。协议兼容网关未实现某项可选能力时，调用方可显式选择 local 或通过模型槽装配只声明支持子集的实现。

工具生成进度属于 ModelEvent 的展示增量，按解析器中的每个调用分别合并。参数累计字节成倍上升时再通知，最后报告实际总量。第三方模型槽按同一事件合同发送已知事实，不能用预览授权。详见协议分册。

### 工具按需声明

协议插件通过 `supportsDeferredTools` 声明原生能力。`ToolSpec.deferLoading` 只由可见注册产生，`tool-result.toolReferences` 由查找结果产生。Messages 按[工具属性](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-reference)编码 `defer_loading`，尾部断点落在最后一条非延后声明上，引用只取本次声明的延后项。命名映射沿用已有 Port。兼容服务默认不用扩展字段。

Agent 的工具结果可选 rereadable 只根据执行时工具注册的读属性与幂等性记录。Provider 帧不能声明本地重读授权。

WireCache 可按上次请求的 transcript 记录数识别应复用的部分。Anthropic 在消息合组后保留同一前缀的标记，回退、禁缓存和普通模型调用不变。

内置 Agent 提升正文中的结构化调用时，首条 tool-call 的 lifted 给出这次提升在同段助手文本中的 UTF-16 起止偏移（右端不含）。普通协议事件不产生此字段。

公开事件 skill-invoked 供应用按 callId 关联同一工具回执。它只有技能引用、调用方式、来源和状态，不是可执行请求。

## 按实际模型定价

Run 的 `usage` 预览和 `usage-recorded` 结算共用本次调用的 `callId` 和累计快照。即使两次用量相同，也按调用编号区分。预览不入账。

`config.model.priceEstimator` 仅由 App 装配。输入为实际模型、协议与不含路径的源站。每次结算最多查一次，不在流式快照或回放时查价。[用量合同](../../../../docs/product/requirements/kernel/model/usage.md)规定单位、缓存读写与缺价处理。上报优先，价格策略失败不得损坏原调用。

计价以单价的十进制值乘整数用量，中途不舍入。缺失输入时仍计入已知缓存命中下界。

ModelResponses 统一在业务请求前查账、派出前复核、发出后结算。共用调用、取消与时钟，下载图片结果不重复记账。图像可保留只有总数的上报，结构化问答可按实际 token 供价。

业务工具可向当前 Run 归属同一笔真实用量。工具调用 ID 只作关联，Host 请求 ID 唯一标识这次派出。独立 App 不需要组装 Run。

已过 Host 派出检查的付费工具若超时，显式预算在实际派出判定和费用入账期间有效。查明未派出不记账。无上限时不因查账暂停其他请求。

图像、转写和 TypeSafe 协议可在 readOutcome 尾参接收可选用量报告函数，在内容检查前同步交回结构化用量。既有实现不必改，成功时仍可从结果取得用量，不重复记账。内置协议字段见 [OpenAI 图像](https://developers.openai.com/api/reference/resources/images/methods/generate)、[转写](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create) 和 [Gemini](https://ai.google.dev/api/generate-content)。

Model 统一规范化提取器用量并合计各窗同口径数字。缓存读是否含在输入中随回执说明，总量独立保留，不重复计入分项。

转写与改图的输入引用按本次调用冻结。每次派出前按当前授权和期限核查，派出后撤回不抹掉此次记账，同时停止后续下载、派生和发布。

派出检查不可用时，只有已经通过最后授权的请求才按可能派出计入用量。Host 明确未派出不记，检查失败本身不产生重试许可。

工具参数按完整协议结构接收，跨帧累计长度由本次模型输出决定。SSE 按行消费，网络分块不是消息大小。解析器只保留当前未闭合行，受 Host 实际资源与 JS 字符串容量限制，不能容纳时失败并清理。进度只计新到的 UTF-8 内容，完整快照不重复计数，命令实参不得作程序名展示。损坏与取消均不能用残缺参数发出工具请求。

与工具块关联的错形容器、冲突块或类型不匹配的增量终止该次解析，空输入只在合法帧中成立。仅最终快照给出调用时照常发 started 与 ready。程序无法无歧义识别时省略预览目标。

Chat 只有从索引 0 连续开始的完整前缀能提前派发。迟到或稀疏时等收尾，按协议索引顺序交给同一批工具的读写屏障。

外部协议给出的费用单位使用内核可公开的线协议标识，不按币种表筛选或转换大小写。App 提供的价目表与预算可用自有计费单位，比较原值。费用回执不携带路径、控制字符、凭据或任意协议正文。

### 结构化问答协议

通过 createRuntime 的 typeSafeAdapters 传入 TypeSafeAdapter 列表。应用在 runtime.typesafe.evaluate 的 protocol 选择实现。内置 typesafe 可被同名实现覆盖，不同协议可以同时装配。同名重复、未知协议或关闭 model-protocol 时，在出网前失败。接口只收模型、状态和问题，返回编码字节，按响应正文解码答案和可选用量。超时使用请求给定值或 config.model.timeoutMs，取消、凭据、传输、费用和观测走已有 ModelResponses 和 Host。

\`\`\`ts
const runtime = await createRuntime({ app, host, typeSafeAdapters: [survey] })
const result = await runtime.typesafe.evaluate({
  protocol: survey.protocol, endpoint, model, credentialRef, state, questions,
})
\`\`\`

无 Provider token 回报时，模型单次和 Agent 对返回帧按连续的 UTF-8 字节数估算。跨帧的代理对只计一个码点。工具生成的参数进度复用同一计数，估算不替代上报。

图片工具使用当前 Run 的 model.images，Runtime 显式配置优先于场景包。直接调用 runtime.images.generate 只使用 Runtime 设置。未指定 maxImages 时保留协议实际返回的全部图片，仍受响应字节、单张字节、资源及 Host 限制。

改图调用在读取资源前固定表单和输入引用，取消信号保持活动。已识别图片以实际媒体类型交给协议，空白响应项不消耗张数额度。

应用显式配置 maxImages 时，正整数只决定接收多少张，Infinity 保留全部，零张或无效值在发送前报 MODEL_REQUEST_INVALID。该值不改变请求张数 n。应用应按实际请求安排费用，服务方仍可能按发送的张数收费。

OpenAI 图片适配器将请求张数发送为 n。Gemini generateContent 的 candidateCount 表示回复数，不能等同出图张数。内置适配器用单独的用户文本段表达显式张数和期望像素，保留原提示词，宽高比与随机种子通过 generationConfig 传入。图片数量和分辨率可能与意向有差异，按资源回执核实，SDK 不补发。参见 [GenerateContent](https://ai.google.dev/api/generate-content) 和 [Gemini 出图说明](https://ai.google.dev/gemini-api/docs/image-generation)。
