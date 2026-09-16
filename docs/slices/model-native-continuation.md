# 显式思考参数与同 Run 原生响应续接

2026-09-15，Flyleaf 连续编码的第二项 Runtime 消费修复。依赖 session-tool-history.md 的事实投影候选先完成，唯一 writer 串行执行。目标：真实 M3 工具往返使用已选思考模式，并沿原生格式保留完整已结束响应。最终完成门仍是真实 Flyleaf Tauri/MiniMax 编码，不以模拟响应通过代替。

## 已证问题与依据

ModelParams 没有思考开关；Anthropic-compatible 序列化没有 thinking。当前官方 [Messages API](https://platform.minimax.io/docs/api-reference/text-chat-anthropic) 明确省略时 M3 thinking 关闭；[M3 Tool Use](https://platform.minimax.io/docs/guides/text-m3-function-call) 要求工具往返保留完整 response.content，含 thinking/text/tool_use。现役流解析只发 reasoning-delta，丢 signature 与原始分块顺序；Agent 下一请求重建 text/tools，故不能称为 M3 原生思考续接。

本合同不引入 JSON 保证：该接口未提供本路径可用的原生约束 JSON 输出，不能用本地校验、强制工具、重试或修 JSON 冒充。保持原预算与严格校验，遇真实新限制再据证据调整合同。

## 行为与关键决策

1. ModelParams 增加明确闭集 thinking: adaptive / disabled（未设置则不发字段）。内置 Anthropic-compatible 声明支持并翻译为 thinking:{type:...}；OpenAI-compatible 及未声明支持的自带 adapter 保持不支持，设置后 dispatch 前失败且不静默丢参数。SDK 不按模型名字或地址自动启用，不发任意 Provider 配置字典。无关 temperature/tool_choice/native JSON 能力保持原状。
2. StreamParser 增加可选、只读的已结束原生响应获取口（具体稳定名称由实现冻结）。仅当选定 adapter 确实支持该语义时返回闭合、类型化的响应块序列。Anthropic 输出支持已使用的 thinking（原文和 signature）、text、tool_use（id/name/input）及该协议已定义的 redacted_thinking（若收到），保持原顺序、内容和签名不改写；以流中 block index/start/delta/stop 收集，含分帧 signature。完整工具参数须与实际已校验调用一致。未知块不可假装保留，缺块/中断/坏 JSON/超边界不得得到可重放的“完整”响应。只在需要原生续接的响应上要求其完整，不以新要求误杀现有纯文本/兼容协议测试流。
3. 原生响应是 Model 协议续接数据，经窄口给同一 Agent Run 的历史记录，不新增长久事件账，不把 signature 发为 unknown，不混进 text-delta、Session.conversation、压缩器文本、普通日志或用户消息。现有 reasoning-delta 呈现语义不变；不从它反拼、补造、修改签名。数据用明确闭集类型，不用任意原始帧/无约束 metadata。
4. 下一工具轮次发送前，只有协议、endpoint、model 均为原目标且当前 adapter 支持时才使用原生响应，随后接真实工具结果。原响应本身不会执行任何工具；实际工具调用仍来自解析校验后的 ToolCall，经原目录/权限/Effect 链。工具名规范化与原生块必须一致，不能绕开未知名称拒绝，也不能把规范名改动破坏已保存原响应。目标或名称映射不匹配时不把旧思考当新目标原生内容：发送原有便携正文/工具事实；不能把思考改成普通文字来迁移。新目标的独立请求仍走既有明确 fallback 控制，不额外自动重试。
5. 原生块在本次 Run 内的工具链保留；已提交跨 Run 续聊和重启沿前一合同的便携事实投影，不声称恢复已经没有保存的原生签名。取消、失败、重启不重放旧执行。此边界不复用裸 provider session id，不新增持久化协议。
6. 原生内容纳入实际上下文/请求体上限：不能在 text/tools 之外偷塞未计费的签名与思考。已有压缩仍按完整工具批次切分，最近未压缩工具响应保持原生内容；旧批次被摘要替换时一起移除原生块，摘要不携带/生成思考签名。保留摘要原子提交、原文选择、累计预算及失败恢复，不扩张上下文上限，不加新摘要器。
7. 流失败/取消时既有 Run 终态及迟到事件规则不变；完整内容只用来续接，不能将 max-tokens/错误/未配对工具请求伪装为执行完成。纯模型 startRun 能接受同一公开 thinking 参数；无工具摘要调用依旧从 text-delta 收正文而忽略 reasoning，不改变摘要合法性标准。

## 主人与四层

Model 拥有参数合同、闭集响应类型和协议编解码；Agent 只保管本 Run 的请求历史并经 Model 口发送；Context 负责既有预算与压缩不变量；Session 仍是执行事实主人，不新增跨 Run 原生思考账。Host 凭据/网络边界不变。

硬边界：来源/目标一致、完整响应不可伪造、未知工具不得执行、权限/取消/预算不能配掉。可替换：原 model-protocol slot 及可选响应窄口。App 可配：显式 ModelParams.thinking；终端用户的选择和保存由 Flyleaf 设置承担，SDK 无设置 UI、不硬编码 MiniMax 默认。

## 允许范围与验收

生产路径：packages/sdk/src/model/core/types.ts、adapter.ts、index.ts；model/api/index.ts；model/plugin/anthropic-compatible.ts、registry.ts；可新增 model/plugin/anthropic-content.ts 承载完整响应解析职责；agent/core/loop.ts、compaction-history.ts；packages/sdk/src/index.ts。若需要现有 model/plugin/openai-compatible.ts 的最小便携序列化类型适配可修改；不得在其实现新的 M3 OpenAI reasoning 协议。无 Session/Host/Tool 执行语义变化。新测试 model-thinking.test.ts、agent-native-continuation.test.ts；必要既有 model-stream-shape.test.ts、model-tool-names.test.ts、agent-reasoning.test.ts、compaction-tool-groups.test.ts、compaction-retention.test.ts 可更新和回归。合同文档由 Main 维护。

验收：公共模型与 Agent 实际请求证明 adaptive/disabled/省略正确；不支持零请求；M3 形状的真实分块流经工具一轮后下一请求完整保留 thinking/signature/text/tool_use 顺序和真实结果，工具只执行一次；碎片、并行工具、规范工具名、错误/取消/目标切换、压缩批次与预算覆盖实际合同风险。不得把仅比较手造请求体当完整链路证据。Main 独立公开 SDK 请求测试在旧实现失败、候选通过；SDK build/类型/受影响测试通过后，Flyleaf 明确设置思考模式并在真实 Tauri 验证，旧凭据不迁移也不读取。

验证命令：./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json；./node_modules/.bin/vitest run（上述定向文件）；./node_modules/.bin/tsc -p tsconfig.typecheck.json --pretty false。不得修无关基线错误。共享源已有变更必须保留；正式 Git/Archive/凭据/Worklog 修改禁止。


## 2026-09-15 SDK 候选验收

唯一 Grok writer grok-4.6/xhigh session 01a0a568-61b7-7051-bbf3-46984ac3231e 已完成；候选 /private/tmp/flyleaf-continuous-use/runtime-repair/prologue，18 个允许路径，native-reviewed.diff。公开获取口为 StreamParser.nativeContent()。Main 发现并经同 writer 修正缺内容块 stop、缺 message_stop、坏 JSON 帧和 signature 错误 index 被误标为完整的缺陷；兼容纯文本公开事件保持。

定向 9 文件/84 项通过，Main 删除两项仅检查声明字段的冗余测试后重新验证对应四项通过（最终等效 82 项）。SDK build 通过。Main 独立原生四项和事实历史四项全部通过，包含真实公开请求、工具副作用次数、分帧签名、原生预算与损坏响应；仅使用人工协议 fixture。最终 SDK 公共 dist 被 Flyleaf 既有适配器、恢复、摘要 3 文件/24 项测试消费通过。全仓类型检查仍是正式基线的 39 处错误，规范化根路径后零新增。

证据均在 /private/tmp/flyleaf-continuous-use/runtime-repair：native-tests-final.log、model-thinking-final.log、native-build-final.log、native-typecheck-final.log、main-runtime-final.log、flyleaf-runtime-compatibility.log。正式生产代码尚未集成；真实 Tauri/MiniMax 验收尚未运行，不将此 SDK 层证据标为内部连续使用完成。Flyleaf 思考设置消费正在串行实现，Mac 解锁是后续真实 UI 验证的必要条件。

## 2026-09-15 正式集成与真实消费者结果

联合32路径已按最早基线精确集成正式SDK，保留用户其余工作；无Git暂存/提交/推送。正式SDK build、Main独立8项、正式Flyleaf适配器/摘要14项+恢复10项及build通过。日志 /private/tmp/flyleaf-continuous-use/runtime-repair/formal-sdk-build.log、formal-runtime-main.log、formal-flyleaf-runtime-compatibility.log、formal-flyleaf-recovery-compatibility.log、formal-flyleaf-build.log。

真实Tauri/MiniMax-M3：Adaptive设置保存并重启恢复，下一Run历史带入7对工具事实及失败终态，同Run原生thinking/tool_use组及签名真实续接，三次严格摘要选择通过且后续工具调用继续。未记录思考或签名值。完整编码未通过：摘要两次在消费侧固定2048输出上限耗尽、正文为空。Flyleaf正在用户授权下独立配置摘要预算并以8192验收；不把此消费者阻塞误报为SDK协议未接通或模型质量已经通过。
