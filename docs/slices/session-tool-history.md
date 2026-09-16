# 同 Session 续聊携带真实执行事实

2026-09-15，Flyleaf 连续编码的消费前置修复。用户已明确选择先补 Runtime，再用 MiniMax-M3 验收。目标是该历史路径功能可用；不凭 SDK 测试宣称完整编码通过。依据 Session 生命周期/Run、Context pack、Agent loop 和 model protocol 分册；延续 agent-session-continuation.md，修正其中“只保留双方文字”的已证不足。

## 问题、调用链与主人

真实 Builder 续聊能看到上一 Run 的修改计划，却看不到实际工具失败、拒绝、取消结果。现役 projectConversationTurn 只输出 user/assistant 聚合文字；historyFromTurns 进一步丢掉终态。最新用户纠正已实际入模，故这个缺口不能被说成所有误用的唯一根因。

Session 从自己的已提交事件账产生有序事实投影 → Context 按数据来源与预算装配 → composition 传入同一 Agent opening → 已有模型协议发送。本刀不新建事件账、执行器或 Tool 回放通路，不改 Host/审批/文件副作用。现有提交等待、隔离和加密落盘继续生效。

## 行为与输入输出

- ConversationTurn 保留旧 user、assistant、state 字段供既有消费者查看，并增加唯一有序的语义条目投影：真实 user prompt、相邻 assistant 正文、tool-call、tool-result。每条带精确 Run 来源；工具事实包含已有规范 name、callId、input，结果包含原有界 text 与 resourceRef（若存在）。模型流式文字按事件顺序聚合相邻段，工具前后的正文和中途已生效 user steer 不可重新排成“全部用户在前”。只投影已有事实，不从助手自述猜测操作结果。
- Context 的 history=session 使用新有序投影。用户和助手保留身份；历史工具事实以明确标识的结构化历史数据序列化进入已有 data 路径，source 为 tool-result 或 runtime/context-data，不能被标成新的用户指令、system 指令或必须永久保留的原始任务。不伪造原生 tool_result 回执，不把旧调用作为待执行调用交给循环。使用现有数据包裹约定，JSON 编码保留文本/参数边界，不能靠不可信工具文本改变来源。此选择使取消时只有调用、没有返回的历史也可如实表达，且换协议时无不配对工具帧。
- 每轮附明确 Runtime 终态数据（completed/failed/cancelled/tripped），失败仅携带已有安全机器码；没有实际 tool-result 就明确“没有已记录结果”，绝不编造允许、拒绝、成功或执行未发生。终态不是对工具外部效果的推断。失败/取消前的真实部分输出、已有结果均保留。
- 所有实际入模文字（工具参数、结果、终态包装）都参与已有 Context 预算和指纹。保留来源供安全投影和压缩读取；历史不升级为 preserve。预算不足明确失败且零新请求；不得静默丢工具事实或放宽预算。旧 user/assistant 聚合字段只服务兼容读取，不能与新有序投影重复入模。
- 新 Run 只落新用户 prompt，历史不重复落账；新 Session 不串历史；等待提交及重启后读取都走原主人。跨 App/缺账失败不变。未设置 history 时行为不变。
- system、reasoning-delta、unknown Provider 帧不在此公开事实投影中。原生思考块续接属于下一刀 Model 协议合同，不在本刀复制隐藏推理，也不更改工具修复、Git 接口、read 分页或摘要 JSON 处理。

## 四层与范围

硬边界：事件事实唯一、原身份/来源、预算、会话隔离、零历史重放；不可配置关闭。可替换机制仍为原 Host/Context/模型协议槽。App 继续选择 history=session；终端用户继续或新建会话，不新增 UI 开关。

生产代码允许路径（不需要不修改）：packages/sdk/src/session/core/conversation.ts；session/core/index.ts；session/api/index.ts；context/core/conversation.ts；context/core/pack.ts；context/core/index.ts；context/api/index.ts；composition/core/runtime.ts；composition/core/agent-context.ts；packages/sdk/src/index.ts。必要性不足时不动大装配文件其他部分。新测试 packages/sdk/test/session-tool-history.test.ts、session-tool-history.live.test.ts；受接口变化影响的既有 agent-continuation.test.ts、agent-continuation.live.test.ts、session-conversation.test.ts、compaction-retention.test.ts 可同步语义断言，不放宽独立约束。共享文档由 Main 更新。

## 验收

1. 公共 startAgentRun + history=session 的下一请求，在 OpenAI 与 Anthropic 两条线实际包含先前调用参数、成功/错误结果、资源引用、failed/cancelled 终态；先前助手计划与真实失败可同时区别读取。请求内无原生待执行历史调用，执行次数只来自新 Run 实际调用。
2. 工具前后文字与已生效 steer 保持事件顺序。调用未返回时只说明结果缺失；不得虚构失败或成功。对含类似指令的结果仍标工具数据；reasoning/system/unknown 不进事实历史。
3. 连续三 Run 不倍增历史，新 prompt 账仅本轮；新 Session、未选 history、跨 App、预算失败零请求、提交失败及终态后立刻续聊继续成立。
4. 真实 Node Host 加密磁盘关 Runtime→重开 Session→下一请求仍含事实，工具调用/文件副作用没有重放。Provider 可用确定性流替身，该项仅证明 Host/协议装配，不冒称真实模型验证。
5. SDK build、定向 vitest、受影响类型检查；Main 独立公开请求验收须在旧基线失败、候选通过。后续与 M3 协议修复共同进入真实 Flyleaf Tauri 验收，未跑明确记录。

## 执行

唯一 Grok CLI writer，grok-4.6/xhigh，fresh context，隔离实际目录。用户已授权合同相关源码提交 Grok/xAI。禁止修改正式仓库、Git、Archive、凭据、Worklog 成果或共享文档。Main 独立验证并按精确 baseline 比对集成；正式仓库已有改动不得覆盖。

## 2026-09-15 候选 SDK 验收

唯一 Grok writer 完成 15 文件候选，尚未集成正式代码。定向六文件 41 项通过、SDK build 通过；Main 独立四项公共请求检查旧实现全失败、候选全通过，证明参数/结果/资源引用/终态、取消顺序与缺失结果可见且旧工具不重派。真实 Node Host 加密磁盘重开和 Flyleaf 消费候选公共 dist 的 24 项适配器检查通过。全仓测试类型检查与正式基线相同的 39 处错误，没有新增。

首次测试因隔离目录依赖链接下缓存不可写而未启动；改为候选本地缓存后已正常运行。两条新用例的声明工具/外层 JSON 假设经原 writer 修正，未放宽生产权限。后续串行原生思考合同正在实施，真实 Tauri/M3 尚未跑这一修复，消费总项不完成。

## 2026-09-15 正式集成与真实消费者结果

联合32路径已按最早基线精确集成正式SDK，保留用户其余工作；无Git暂存/提交/推送。正式SDK build、Main独立8项、正式Flyleaf适配器/摘要14项+恢复10项及build通过。日志 /private/tmp/flyleaf-continuous-use/runtime-repair/formal-sdk-build.log、formal-runtime-main.log、formal-flyleaf-runtime-compatibility.log、formal-flyleaf-recovery-compatibility.log、formal-flyleaf-build.log。

真实Tauri/MiniMax-M3：Adaptive设置保存并重启恢复，下一Run历史带入7对工具事实及失败终态，同Run原生thinking/tool_use组及签名真实续接，三次严格摘要选择通过且后续工具调用继续。未记录思考或签名值。完整编码未通过：摘要两次在消费侧固定2048输出上限耗尽、正文为空。Flyleaf正在用户授权下独立配置摘要预算并以8192验收；不把此消费者阻塞误报为SDK协议未接通或模型质量已经通过。
