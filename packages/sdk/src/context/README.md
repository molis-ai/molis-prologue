# context

连续整理沿用 App 的 compactAboveTokens：首次按完整上下文触发，实际整理后按新增量再次触发。窗口硬检查和 Provider 溢出不等待新增量；摘要器、App 配置和用户界面归属不变。见 [消费触发合同](../../../../docs/slices/model-facing-gaps.md)。

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/context/`](../../../../docs/product/requirements/kernel/context.md)
> 进入队列：第 8 段（读侧）、第 13 段（压缩）

## 唯一职责

这一轮模型看见什么：来源与权限、忽略规则、项目指令、嵌套规则、预算计数、打包，以及压缩与分支摘要。

## 不拥有

不拥有 Memory 条目本身，不拥有大结果分块，不拥有 Prompt cache。只有本模块提交「本轮正式包」。

## 可配与可换

- **槽（可换执行逻辑）：** `context-pack`——这一轮装什么进上下文；`context-compaction`——满了怎么压。
  - **可用性：** `context-pack` ✅ 已建（收一份 `ContextPack` 打包器）；`context-compaction` ✅ 已建（收一份 `ContextCompactor`，已接到 Agent 循环与分支摘要，SDK 不自动装摘要器——没挂就报 `unavailable`，超预算时明确失败而非静默丢历史）。**可选官方默认件**（`D-46`）：`createSameModelCompactor({ sessions: () => runtime.sessions, target })`（`plugin/same-model-compactor.ts`）——每次摘要开一条临时会话、对 App 点名的同一个模型跑一跑（钥匙只以 `credentialRef` 出现，Runtime 照记用量）。`target` 可以给函数，每次摘要现取（装槽时钥匙引用还没写、或中途换了模型都跟得上）。旧段按数据交过去：每次调用一个随机边界标签，记录正文与属性（角色、来源、出处）里的 `<` `&` `"` 先中和，正文造不出能闭合的假记录或假「当前请求」；边界与信任规则（「用户要求」只认 `source="user"` 的记录）总会附在系统提示后，`prompt` 只换「怎么写」那一段。那一跑的用量经 `reportUsage` 归到父 Run；`signal` 一到就取消那一跑、抛 `CANCELLED`（原因在 `cause`）；失败原样抛、说空抛 `CONTEXT_COMPACTION_INVALID`，交给 `continueWhenCompactionFails` 决定去留；攒到上限就取消那一跑，按已收文字经 `clampGeneratedSummary`（`core/compaction.ts`，与循环核的同一条上限：包装后不超 `MAX_COMPACTION_SUMMARY_BYTES`）夹紧并标明。不装行为不变。整张槽状态表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（`config.<模块>`）：** `config.context.instructionNames`（默认 `AGENTS.md` / `CLAUDE.md` / `.prologue/instructions.md`，按相对路径后缀匹配）、`config.context.maxInstructionChars`（单份说明上限，默认 `MAX_INSTRUCTION_CHARS = 100_000`）、`config.context.maxUntrustedChars`（单条不可信数据上限，**没有默认值**：不声明不截；声明了 `contextItem({ maxChars })` 按它截、留带数的痕、记 `cut`，Agent 开跑时为每条截过又进了包的数据发 `context-truncated`；写坏的值按没给算并记开发期诊断（带收到的原值）——写错了等于没设上限，没有兜底的数；`Infinity` 明说不截）、`config.context.ignored`、预算档、`config.context.microCompaction`（旧工具观察收成短标记：`keepRecentTurns` 最近几轮全文、`minBytes` 多小的不收、`stepTurns` 默认 4 按批推进切点保前缀缓存稳定，设 1 恢复逐轮滚动；改世界那一笔的回执不收，见 `MicroCompactible.rereadable`）。 数据条目的截点保留完整 Unicode 码点。上限为 1 时，首个码点若占两个 UTF-16 单元就整对保留。
- **不可配（硬边界）：** `HARD_SENSITIVE` 硬敏感名单——配掉就没有笼子。判据（`hitsHardSensitive`）住在 `kernel`，忽略规则、`effect-policy` 的硬拒绝表和 Host 按真实路径的复核共用这一份（Tauri Host 有对账的 Rust 版）。名单和判据都从包入口导出：App 要在自己那一侧先判一条路径（例如凭据路径提示）时直接用它们，不另抄一份。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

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

显式续聊带入的历史保留 user/assistant 角色、来源与时序，不能把 assistant 当成用户指令。历史与当前 Prompt 一起受现有预算约束，并有可查看的实际入模投影；预算不足零请求，不静默截掉前文。当前角色/项目规则与旧会话 system 指令分开，后者不继承。见 [补充合同](../../../../docs/slices/agent-session-continuation.md)。补充、带入、未读与已生效这几种运行时事实只留短事实（`kind` 与 `steerId`），不再每条附英文免责说明；未读那一句的正文照旧不入模（2026-11-29，`C-05`）。

## 压缩原文与来源合同

ContextCompactor 的来源输入、原文摘录选择校验、预算和兼容 string 返回见 [压缩保留合同](../../../../docs/slices/compaction-retention.md)。来源由 Runtime/Agent 赋予，摘要器只能选择已提供的原文；本 Run 已提交摘录不可在后续压缩中静默删除。摘录先逐字、再按空白宽松归一定位，坏的单条跳过；压缩不扫摘要正文找系统工具名（2026-11-29，`C-01`）。

## 历史工具数据合同

history=session 的工具事实和终态按结构化历史数据进入同一预算与来源装配，不是新的用户指令或待执行工具。实际包装、参数和结果都计入预算；历史顺序与来源保留，不能把失败、取消或缺失结果改写成已完成。见 [消费修复合同](../../../../docs/slices/session-tool-history.md)。

## 显式空摘录

Agent 压缩可用显式 excerpts 空数组表达“不新增摘录”，仍须真实缩短并保留所有保护项、满足预算和取消原子性；缺失/非法结果及空 string 仍无效。分支生成仍要求正文。见 [合同](../../../../docs/slices/compaction-empty-selection.md)。

显式固定文本资料由Resource持有原字节、Agent冻结引用、composition有界读取，再经本模块按必需数据装包。失效/超限不退化为标题或当前路径正文。见 [消费合同](../../../../docs/slices/agent-text-materials.md)。

固定资料消费补充（2026-09-16）：按 [资料合同](../../../../docs/slices/agent-text-materials.md) 的线路修复，Context负责数据条目的显式JSON来源包装及预算，composition两个入模入口复用同一表示；原pack正文不变，资料不能伪装成裸用户授权。

上下文整理器可通过既有输入的 reportUsage 转交同 Runtime 已结算调用；父 Run 只记录归属与本轮预算，不重复记录 Runtime 总预算。硬边界、可替换摘要器、App 模型选择及失败/取消/恢复见 [整理用量合同](../../../../docs/slices/compaction-usage.md)。无新增阈值或用户设置。

## 记忆关联与包装计数

记忆条目通过结构化 `receiptId/ref/version` 关联 Context，origin 只作来源展示，不承担身份解析。选择和最终计量复用同一个 TokenCounter，完整计入实际数据、摘录或摘要包装；已选中、已装包、已派发由各自主人分别结算。本模块只做无状态投影与硬预算检查，不拥有 Memory 授权、Run 总额度或网络发送事实。App 传入计数器和已求交的剩余预算，不能配置掉完整计数与来源核对；具体范围与集成验收见[记忆策略短合同](../../../../docs/slices/memory-strategy.md#s3-bcontext-的记忆关联与实际包装计数)。

同 Run 的 Memory 原件失效时，Agent 在模型准备和压缩分区前移除带该来源的完整投影；混源摘要/摘录保守整块移除，普通消息及审计事件不变，不退累计额度。Context 不推断删除，也不识别无标注普通正文；Memory 主人仍核当前许可，最终派发门保留。见[同 Run 投影合同](../../../../docs/slices/memory-strategy.md#s3同一-run-移除失效记忆投影)。

## 可寻址 Memory 投影

canonical `ContextMemoryReference.modelIdentity?: { scope }` 由 Runtime 从授权 snapshot 派生；ID 复用 ref。模型 JSON 在既有数据包装加入 memory.id / scope；完整包装计量。canonical 校验拒绝伪造或删除注解，以及带可寻址来源的 summary / excerpt / 混源 entry，正文必须完全一致。它是投影事实而非授权；自定义 context-pack 仍不能创建 Memory provenance。硬边界与 App 选择见 [C1 短合同](../../../../docs/slices/memory-strategy.md#memory-v0-c1可寻址-canonical-context2026-11-04本地增量)。

## Two-Zone `system` 与阶梯微压缩（窗口 B）

- **硬边界**：`ContextItem.zone: "dynamic"` 仅作用于系统指令（`trust === "instruction" && source !== "user"`），不改变 `trust` 也不绕过入站注入筛查；认不出的 `zone` 在 `contextItem` 里按静态读、不报错，开跑入口与协议线路同一口径（`user` / `assistant` 上的 `zone` 忽略，见 [Agent README](../agent/README.md)）；打包排序为静态 `developer` → 静态 `project-instructions` → 动态 `system` → `user` → `data`。`microCompactObservations` 在切点收起旧工具观察时同步过期并剥离旧 `imageRef`，防止历史截图每轮重发。
- **App 可配置**：`config.context.microCompaction` 新增 `stepTurns`（`DEFAULT_MICRO_COMPACTION.stepTurns = 4`，按批推进切点保 KV-Cache 前缀稳定；设 `1` 恢复逐轮滚动）；`AgentContextOptions.dynamicInstructions` 供 App 显式注入动态系统区指令。详见 [Harness 优化计划](../../../../docs/slices/harness-optimization-plan.md)。
