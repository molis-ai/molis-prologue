# Agent 在同一 Session 继续上下文

## 用户结果与事实

Flyleaf 当前只读 Coding Agent 项要求用户继续提问时模型仍知道此前双方说过什么，重开已完成会话后也成立。Session 是 Prologue 的执行消息主人，消费 App 不复制执行正文数据库、不自行回放成一条新用户消息。

2026-09-09 独立公开 SDK 验证：同一 Session 的第二个 startAgentRun 只传新问题，实际 Provider 请求不含第一轮用户 TOKEN-ALPHA 或回答 TOKEN-BETA；若手动传 user/assistant/user，agent-context 将三条都标为 source=user，线上的三个 role 全为 user。复现仅用 Memory Host 观察公开协议请求，不是模型行为证据。现有 Session.replay/terminalRuns 能恢复事件账，缺的是显式续聊接入。

## 范围与接口语义

先更新 Session 与 Agent/Context 合同后实现：

- Session 提供只读的会话历史投影（建议 `conversation()`），由同一已提交 Run 事件账派生，不新增持久聊天账本。包含精确 Run 来源、有序用户消息、模型文本与终态。不得把 system Prompt、隐藏推理、原始 Provider 帧、未配对工具调用或尚未结算的执行伪造成已完成对话。
- `startAgentRun` 加显式会话历史选择（建议 `history: "session"`；未设置仍保留既有独立起跑语义）。本轮只传新用户任务；SDK 自己读取同 Session 已提交历史，按原有 user/assistant 角色与时序加入同一 Agent 循环。历史不能再次记为本轮新 prompt，也不重播历史工具调用。最小续聊保留双方文本；历史工具结果仍可从 replay 查看，需要进一步事实时模型通过当前只读工具重新读取，不伪造工具回执。
- 历史必须参与现有 Context 预算，角色与来源不可丢。不能把旧 assistant 文本经 `source:user` 扁平路径交付；可使用结构化会话历史的单独预算/装配字段，并提供实际入模的安全历史来源投影。必要历史放不下时明确预算失败，出网为零；不悄悄只留最后几轮、不在本项另造摘要器。现有压缩机制和后续压缩 UI 不扩范围。
- 会话终态通知与异步提交有真实时序差。历史读取等待该 Session 已开始的提交完成；提交失败明确失败，不能靠 sleep 或空历史继续。重启后从当前 Host 加密账读取；跨 App 不可读，未知会话不返回假的空历史。
- 取消/失败轮的已发生用户输入和模型部分输出可读，终态要明确；不包装为完整答案。新会话历史为空，开启新 Run 不引入别的 Session。角色/项目指令仍由本次 Character 和上下文装配，旧角色 system 不混进新角色。
- 不实现 pause/steer UI、分叉/回退新功能、后台调度、通用聊天产品、第二套事件持久化。原有原子提交/重放/引用规则继续成立。已有手动 messages 接口的无关语义不顺手重构；本项显式续聊入口必须独立证明角色和记账正确。

## 四层

硬边界是 Session 归属、消息与指令来源、只读投影、不自动执行历史工具、预算与提交失败零出网。可替换机制仍是现有 Host/协议/上下文装配，不另造循环。App 通过显式 history 选择是否续聊，预算沿既有配置；终端用户在 App 选择继续或新建会话。

## 允许修改与依赖

生产范围：Session 公开合同/事件账只读投影及必要提交等待、composition/startAgentRun 的历史装配、agent recipe/loop 的历史输入、Context 必要的来源与预算类型、对应公开导出与错误合同。只修改确实受调用链影响的文件；具体允许路径：`packages/sdk/src/session/core/session.ts`、同目录 `conversation.ts`（若需独立完整投影职责）、`session/core/index.ts`、`session/api/index.ts`；`composition/core/runtime.ts`、`composition/core/agent-context.ts`、`composition/api/index.ts`；`agent/core/loop.ts`；`context/core/pack.ts`、`context/core/budget.ts`、`context/core/conversation.ts`（若需完整历史预算/装配职责）、`context/core/index.ts`、`context/api/index.ts`；`model/core/types.ts`、`kernel/core/error.ts`、`packages/sdk/src/index.ts`；新增 `packages/sdk/test/agent-continuation*.test.ts`、`session-conversation*.test.ts` 与确有接口影响的既有测试。文件存在才修改，禁止为对称全部创建。不能复制任意跨模块存储，不改 Native/工作区授权、工具执行或审批语义。测试覆盖真实生产公开接口及 Node Host 磁盘；文档由 Codex 写。属于既有 Session/Agent/Context 完成门的消费补充，不跳到研究等新场景。

用户已明确授权 Grok CLI 处理本项所需 Prologue 源码。目录授权接缝已通过接口校验并集成；本项串行交给同配置 Grok writer，主会话负责独立验收与集成。

## 验收

1. 连续至少三轮实际协议请求保留独立 user/assistant 顺序、无倍增或丢前文；新 prompt 事件只记录本轮新用户输入，历史无重复工具派出。
2. 新 Session、另一 App、取消与失败部分答案、缺账、提交失败、预算不足，结果与最终事件/存储/出网副作用一致。
3. 第一轮终态后立刻发第二轮，制造真实慢提交交错；历史等待提交而不丢轮。故意删掉历史或变更 assistant 身份，关键断言稳定失败。
4. Node Host 真实临时目录上关 Runtime→重开 Session→继续，前文保持而不重放执行。真实 Provider 与最终 Flyleaf Tauri 连续问答作为真实消费完成门，未跑明确记未跑。

## 2026-09-09 接口验收

Grok CLI / grok-4.6 / xhigh 实现，经主会话独立验收后无冲突集成。17 项新测试与 101 项现有 Context/Session/Character/Agent 回归通过，SDK 构建通过。新增测试 6 处类型错误已由原 writer 修正；全仓类型检查只剩与基线相同的 10 处无关错误。

独立公开 SDK 请求检查覆盖 OpenAI-compatible 与 Anthropic-compatible：原 user/assistant 身份与顺序、新会话隔离、提交失败时 startAgentRun 零新请求均通过。独立副本故意把历史 assistant 转为 user，三轮请求断言稳定失败，确认测试能抓住已复现根因。Node Host 测试使用真实加密落盘与重开，Provider 使用脚本替代；真实 Provider 与 Flyleaf Tauri 尚未跑，相关队列仍保持补验收。

Flyleaf 从第一轮起就使用 history: session，本轮事件只记录新用户任务。投影读取已有事件的角色，不恢复旧版本事件从未保存的更细来源；不在本项迁移旧应用的聊天记录或复原已丢失的来源标签。

## 2026-09-15 修一条用例里的两个数

`历史放不进窗口就预算失败，第二轮出网为零` 这一条之前一直红，**是用例的
数不对，不是实现不对**。

窗口原来两处都写 80。不带历史那一半永远过不去——**工具清单是必需项**，
三十来个系统工具的 schema 自己就要五千上下，跟历史一点关系都没有。历史
原来是 4000 个字符，在改大之后的窗口里又装得下，于是本该失败的那一半不
失败。

现在两处用**同一个** 6000，历史放大到 40000 字符。这一条才说得成那句话：
*同一个窗口下，带历史的过不去，不带历史的过得去*。两处用不同的数，它就
退化成「小窗口会失败、大窗口不会」——那什么也没测。

顺带核过一件事：不带 `history: "session"` 那一路**确实不打包会话历史**
（`conversation` 是 0，请求正文里只有这一轮的用户消息）。
