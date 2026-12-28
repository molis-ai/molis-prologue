# context

连续整理沿用 App 的 `compactAboveTokens`：首次按完整上下文触发，实际整理后按新增量再次触发。窗口硬检查和 Provider 溢出不等待新增量；摘要器、App 配置和用户界面归属不变。

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/context/`](../../../../docs/product/requirements/kernel/context.md)
> 进入队列：第 8 段（读侧）、第 13 段（压缩）

## 唯一职责

这一轮模型看见什么：来源与权限、忽略规则、项目指令、嵌套规则、预算计数、打包，以及压缩与分支摘要。

## 不拥有

不拥有 Memory 条目本身，不拥有大结果分块，不拥有 Prompt cache。只有本模块提交「本轮正式包」。

## 可配与可换

- **槽（可换执行逻辑）：** `context-pack`——这一轮装什么进上下文；`context-compaction`——满了怎么压。
  - **可用性：** `context-pack` ✅ 已建（收一份 `ContextPack` 打包器）；`context-compaction` ✅ 已建（收一份 `ContextCompactor`，已接到 Agent 循环与分支摘要，SDK 不自动装摘要器——没挂就报 `unavailable`，超预算时明确失败而非静默丢历史；挂了的，放不下就按 `core/tool-receipt.ts` 的写法收起旧内容接着做）。**可选官方默认件**（`D-46`）：`createSameModelCompactor({ sessions: () => runtime.sessions, target })`（`plugin/same-model-compactor.ts`）——每次摘要开一条临时会话、对 App 点名的同一个模型跑一跑（钥匙只以 `credentialRef` 出现，Runtime 照记用量）。`target` 可以给函数，每次摘要现取（装槽时钥匙引用还没写、或中途换了模型都跟得上）。旧段按数据交过去：每次调用一个随机边界标签，记录正文与属性（角色、来源、出处）里的 `<` `&` `"` 先中和，正文造不出能闭合的假记录或假「当前请求」；边界与信任规则（「用户要求」只认 `source="user"` 的记录）总会附在系统提示后，`prompt` 只换「怎么写」那一段。那一跑的用量经 `reportUsage` 归到父 Run；`signal` 一到就取消那一跑、抛 `CANCELLED`（原因在 `cause`）；失败原样抛、说空抛 `CONTEXT_COMPACTION_INVALID`，交给 `continueWhenCompactionFails` 决定去留；攒到上限就取消那一跑，按已收文字经 `clampGeneratedSummary`（`core/compaction.ts`，只在 App 明确声明时约束包装后的 maxSummaryBytes）夹紧并标明。不装行为不变。整张槽状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)。
- **可配（`config.<模块>`）：** `config.context.instructionNames`（默认 `AGENTS.md` / `CLAUDE.md` / `.prologue/instructions.md`，按相对路径后缀匹配）、`config.context.maxInstructionChars`（单份说明上限，默认 `MAX_INSTRUCTION_CHARS = 100_000`）、`config.context.maxUntrustedChars`（单条不可信数据上限，**没有默认值**：不声明不截；声明了 `contextItem({ maxChars })` 按它截、留带数的痕、记 `cut`，Agent 开跑时为每条截过又进了包的数据发 `context-truncated`；写坏的值按没给算并记开发期诊断（带收到的原值）——写错了等于没设上限，没有兜底的数；`Infinity` 明说不截）、`config.context.ignored`、预算档、`config.context.microCompaction`（旧工具观察收成短标记：`keepRecentTurns` 最近几轮全文、`minBytes` 多小的不收、`stepTurns` 默认 4 按批推进切点保前缀缓存稳定，设 1 恢复逐轮滚动；改世界那一笔的回执不收，见 `MicroCompactible.rereadable`）。 数据条目的截点保留完整 Unicode 码点。上限为 1 时，首个码点若占两个 UTF-16 单元就整对保留。
- **不可配（硬边界）：** `HARD_SENSITIVE` 硬敏感名单——配掉就没有笼子。判据（`hitsHardSensitive`）住在 `kernel`，忽略规则、`effect-policy` 的硬拒绝表和 Host 按真实路径的复核共用这一份（Tauri Host 有对账的 Rust 版）。名单和判据都从包入口导出：App 要在自己那一侧先判一条路径（例如凭据路径提示）时直接用它们，不另抄一份。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 旧 `agent` 的打包侧 + 旧 `context-source` 的边界 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **按来源和预算装箱。** context-pack 按授权根、记忆、对话、规则、显式资源分类，超了记省略，不偷偷塞爆。budget ledger 管迭代次数、输入输出 token、墙钟时间。
- **来源种类是闭集。** provider-kind 只有 local-file、local-folder、public-web、connector，不是任意插件名。
- **索引清单有状态。** index-manifest-state：staging / ready / quarantined。坏了的进隔离，不假装能搜。
- **硬上限。** max-depth 0–64、max-files 最多 10000、search-limit 1–200、redirect-limit 0–10。超了直接拒绝，不在运行时再发明一套配额。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 会话历史的装配合同

显式续聊带入的历史保留 user/assistant 角色、来源与时序，不能把 assistant 当成用户指令。历史与当前 Prompt 一起受现有预算约束，并有可查看的实际入模投影；预算不足零请求，不静默截掉前文。当前角色/项目规则与旧会话 system 指令分开，后者不继承。跑中补的话排在它生效的地方（`steer-applied`），和那一跑自己看到的位置、写法一样，不另附「收到」「生效」「带进来」的说明；只有没读到的那一句留一条短事实（`kind` 与 `steerId`），正文照旧不入模。

## 压缩原文与来源合同

`ContextCompactor` 消费由 Runtime/Agent 赋予来源的输入，兼容返回 `string` 或结构化摘要+原文摘录选择；摘要器只能选择已提供的原文，旧摘录交给本次融合，成功后被新快照替换。摘录先逐字、再按空白宽松归一定位，坏的单条跳过；压缩不扫摘要正文找系统工具名。跨会话压缩材料（`source: "cross-session"`）使用随机边界 nonce 包装并强制保持不可信 `data` 级。

摘要器带 `segments`（`SegmentWriting`）就按事情分段：每段只从账上那一段原文写一次，另有一页「现在的情况」每次重写。切在哪、写成的什么时候换上、超过上限动哪几段，都在外面定，摘要器一次只写一份。规则见[按事情分段](../../../../docs/product/requirements/kernel/context/compaction.md#按事情分段)。纯的那一半（账上有哪些行、怎么切、入口怎么写）在 `core/segments.ts`。

## 历史工具数据合同

`history: "session"` 的工具事实和终态按结构化历史数据进入同一预算与来源装配，不是新的用户指令或待执行工具。上下文包看到的是数据那一种写法（`[historical …]`）；内置循环另拿到同一步当时的原样（`TrackedHistoryMessage.wire`），送出去的就是那一份：调用和它的结果成对、紧挨着，字节和上一跑最后一次请求一样，对方按前缀缓存时整段按缓存价读。任务以外进到一跑里的话也一样，在哪说的、怎么写的，下一跑原样还在：开跑前收下的信（等待和子任务的结果也走这里）排在任务前面，放不下的那几封这一跑没看见，账上写明没读到，下一跑排在这一跑后面读，排队带进来的排在任务后面，跑中到的信、补的话、交到手上的等待结果排在读到它们的那一次请求之前；人的话是原话，别人的写成 `[peer note …]`、`[app note …]`。实际包装、参数和结果都计入预算；历史顺序与来源保留，不能把失败、取消或缺失结果改写成已完成。

## 显式空摘录与固定文本资料

Agent 压缩可用显式 `excerpts` 空数组表达“不新增摘录”，仍须真实缩短并保留所有保护项、满足预算和取消原子性；缺失/非法结果及空 `string` 仍无效。分支生成仍要求正文。

显式固定文本资料由 Resource 持有原字节、Agent 冻结引用、`composition` 有界读取，再经本模块按必需数据装包（Context 负责数据条目的显式 JSON 来源包装及预算，`composition` 两个入模入口复用同一表示；原 pack 正文不变，资料不能伪装成裸用户授权；失效/超限不退化为标题或当前路径正文）。App 给它起了 `stays` 名字的，JSON 里多 `name` 和 `holds` 两格，说明同名的后面再说一次之前它都算数；历史里的那一行（`TrackedHistoryMessage.told`）由 Agent 按引用重读后交进来，这里不存正文。

上下文整理器可通过既有输入的 `reportUsage` 转交同 Runtime 已结算调用；父 Run 只记录归属与本轮预算，不重复记录 Runtime 总预算。

## 记忆关联与包装计数

记忆条目通过结构化 `receiptId/ref/version` 关联 Context，`origin` 只作来源展示，不承担身份解析。选择和最终计量复用同一个 `TokenCounter`，完整计入实际数据、摘录或摘要包装；已选中、已装包、已派发由各自主人分别结算。本模块只做无状态投影与硬预算检查，不拥有 Memory 授权、Run 总额度或网络发送事实。App 传入计数器和已求交的剩余预算，不能配置掉完整计数与来源核对。

同 Run 的 Memory 原件失效时，Agent 在模型准备和压缩分区前移除带该来源的完整投影；混源摘要/摘录保守整块移除，普通消息及审计事件不变，不退累计额度。Context 不推断删除，也不识别无标注普通正文；Memory 主人仍核当前许可，最终派发门保留。

## 可寻址 Memory 投影

canonical `ContextMemoryReference.modelIdentity?: { scope }` 由 Runtime 从授权 snapshot 派生；ID 复用 ref。模型 JSON 在既有数据包装加入 `memory.id` / `scope`；完整包装计量。canonical 校验拒绝伪造或删除注解，以及带可寻址来源的 summary / excerpt / 混源 entry，正文必须完全一致。它是投影事实而非授权；自定义 `context-pack` 仍不能创建 Memory provenance。

## Two-Zone `system` 与阶梯微压缩

- **硬边界**：`ContextItem.zone: "dynamic"` 仅作用于系统指令（`trust === "instruction" && source !== "user"`），不改变 `trust`，仅 `developer` 来源免入站筛查；认不出的 `zone` 在 `contextItem` 里按静态读、不报错，开跑入口与协议线路同一口径（`user` / `assistant` 上的 `zone` 忽略，见 [Agent README](../agent/README.md)）；打包排序为静态 `developer` → 静态 `project-instructions` → 动态 `system` → `user` → `data`。`microCompactObservations` 在切点收起旧工具观察时同步过期并剥离旧 `imageRef`，防止历史截图每轮重发。
- **App 可配置**：`config.context.microCompaction` 支持 `stepTurns`（`DEFAULT_MICRO_COMPACTION.stepTurns = 4`，按批推进切点保 KV-Cache 前缀稳定；设 `1` 恢复逐轮滚动），单次 Run 可用 `AgentContextOptions.microCompaction` 覆盖；`AgentContextOptions.dynamicInstructions` 供 App 显式注入动态系统区指令。完整压缩需求见 [`compaction.md`](../../../../docs/product/requirements/kernel/context/compaction.md)。

重放查找工具记录时，历史只提示按当前声明取形状，不再送出旧清单、旧参数或对应资源引用。原始事件不受影响。

`config.context.compaction.triggerRatio`、`keepTailRatio` 控制触发和尾窗。默认 0.75、0.18，显式 token 阈值优先。单次 Run 用 `AgentContextOptions.keepTailRatio` 覆盖尾窗，派出的子任务跟着它。工作快照按普通数据回灌，约定见[压缩](../../../../docs/product/requirements/kernel/context/compaction.md)。

压缩前可选步骤受 config.context.compaction.beforeCompactionTimeoutMs 控制，超时中止该步骤，摘要继续。其余见[压缩](../../../../docs/product/requirements/kernel/context/compaction.md)。

官方与第三方压缩器同样可选用 summarizeWithPrefix。由父 Run 校验、发出和核算，返回纯文本。未适用时才按 App 已装配的冷摘要处理。

摘要能力只在当前回调期间有效。压缩器需等待请求和用量结算，异步准备后可用 assertSources 复核材料。内置协议在上次实际消息或工具声明变化时改用冷摘要。引用在等待期间撤销则本次不提交。

`config.context.maxUntrustedChars` 接受原固定数值或 `{ windowRatio: 0.25 }` 这类 App 选择。比例按 Run 窗口和本地保守估算折成字符上限，正文不拆代理对，整包预算另算。信件在条目上提供 envelope 用于原文回读。

固定文本整段筛查先于切分，跨段命中仍在起始段保留一次规则提示。摘录限于段内。

工作快照按实际请求窗口和缩短条件校验。只在 App 设置 config.context.compaction.maxSummaryBytes 时附加 UTF-8 包装预算，压缩器请求与恢复同用该声明。

压缩来源保留合法引用，App 或场景可声明 config.context.compaction.maxOriginChars，按 UTF-16 码元计。超出时整条省略来源标签，原材料不动。0 隐去所有标签，Infinity 清除长度限制。绝对路径、越根、伪造标签始终不能进入来源。分支与工作快照用同一来源规则。

落盘分别记录生成摘要和逐字摘录，保存经过过滤的摘录来源，不存临时分隔符。重开以新分隔符包装为数据，按实际模型可见字节累计。恢复失败或新预算不允许时舍弃全部投影及其覆盖进度，按原对话构建。公开 historyFromTurns 只收原会话轮次，覆盖进度仅供运行时使用。

同前缀摘要沿用父请求的输出上限。冷摘要可通过 `SameModelCompactorInput.maxOutputTokens` 指定每段的输出上限，创建压缩器时校验为正的安全整数。模型因 `max-tokens` 停止时，结清已报用量后以 `MODEL_OUTPUT_TRUNCATED` 拒绝快照。即使冷摘要未指定 `maxOutputTokens`，被 Provider 默认上限截断也会导致本次压缩失败。旧历史仍生效，后续再次满足压缩条件时可重试。

显式 `maxSummaryBytes` 按最终数据包装、JSON 与小于号转义计，跨片代理对合并计量。因超出该预算主动取消时，等取消成功后仍交回带标记的截短文本。

CompactionModelRun 的取消与用量按终态收尾，不按秒数猜。使用 runtime.sessions 无附加要求。外部实现应在发完用量后发终态，确认已封口且不会再发终态时可给只读 sealed，取消完成时为 true 才按封口处理。取消失败时不能提交部分摘要。

分支摘要生成结果受显式 maxSummaryBytes 约束，手写不会调用压缩器，分支默认不另限 2000 字。

交回来的是一次工具调用（真调了，或整段就是写成标签的调用）不算摘要：同前缀那一次改走冷摘要，冷摘要同一段再要一次，还是就报 `CONTEXT_COMPACTION_INVALID`，原历史留着。

createSameModelCompactor 的冷请求没有独立默认字数、块数或尝试次数。可选 maxInputChars 按系统文字、换行和用户材料合计 UTF-16 码元。Agent 同时交入真实窗口计量，复用前缀仍由父请求核账。超出预算或 Provider 报明确窗口溢出则按完整码点逐段送入，保留来源和前次工作快照。已成功部分不因后续溢出重跑。连分隔符、前次快照和一个码点也放不下时保留原文并报告失败。分块可能发生多次收费调用，每次都应服从调用方的预算与取消。

CompactionModelSessions.create 接受可选 beforeSingleDispatch。Runtime 的临时会话在每次明确的 Session.startRun 派出前经同一 Host 复核，可返回同步检查函数，拒绝不出站。不持久化回调，不替代 Agent 的授权链。官方冷热摘要都在实际派出时重新核对源材料，外部会话适配器也应在出站前执行该检查。

滚动生成先合并上一份快照，再送入后来发生的记录，最后送入当前用户约束。每个新片段按当次实际包装重新估计容量，短记录标签开销不得永久缩小后续分块。协议确认的窗口溢出才改变本轮 Provider 试探额度。

context-pack 可投影当前模型所读历史，不接收或写入持久化覆盖位置和未包装的摘要。只有保留历史顺序、内容、来源与生命周期的视图可继续更新原检查点。改写或精简历史只影响本次 Run。Session 仍是唯一持久化主人。

Provider 一次窗口错误只为未送出的片段调整试探大小。后续快照所占空间发生变化时按实际输入重算，失败的二分中点没有决定权。

挂载的资料命中用 `ContextItem.citation` 携带来源登记、索引版和块，只供核对出处，不能据此扩大权限。资料保持数据级，是否仍然有效由来源模块裁定。

`config.context.reminders` 冻结到 Run。`maxCount`、`maxCharsPerReminder`、`maxTotalChars` 分别控制单次提醒的条数、每条正文与所有条目（含分类前缀）的长度，默认沿用 `DEFAULT_REMINDER_LIMITS`，不计算外层标记和省略提示。0 关闭提醒，`Infinity` 移除该项预算。技能提示在同一 Run 内分次展示，发现技能时不重复附。后台命令的结束不走提醒：在模型边界单独说一句（0 时不说，一次最多 `maxCount` 条），没说到的留在所属 Session 供下次说或显式等待。

同一跑可在后续轮复用 callId。每条工具回执只抵消一条此前同名、同编号的请求，未匹配的一次仍按缺回执保留，不能采信早先同编号的结果。
