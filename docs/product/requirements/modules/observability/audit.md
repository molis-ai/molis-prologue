# 审计与错误

> 集合：通用模块 / 可观察性 的逻辑说明
> 主人：[可观察性](../observability.md)
> 不拥有：执行账本身、完成证据清单、产品文案。

## 这是什么

给 App 看一次 Run 里发生了什么的安全摘要：谁批的、哪条规则、哪份 Host 能力。公开错误只有机器码和有界安全上下文。密钥和裸路径不能出现。

例如一次编码失败。App 收到稳定错误和脱敏时间线，没有 API Key，也没有 `/Users/...` 绝对路径。不认识的事件种类标成 unknown，不编造成功。

## 谁可以写

本块只读投影。执行模块写入事实。投影失败不得回写执行账，也不得卡住执行。审计失败（关键授权没记下）按策略失败，不能假装没发生。普通指标失败不得改变业务结果。

## 状态与转换

1. **订阅安全摘要。** 工具、命令、审批可追溯，可脱敏。`createAuditProjection` 给每一种现役 Run 事件一个归类（`PL-21`）：工具与命令回执归 `tool-activity`（失败带机器码），等人归 `waiting`，暂停 / 换角色 / 重复提醒 / 恢复归 `control`，子 Agent 起停归 `subagent`，压缩 / 记忆 / 待办 / 写过的文件数归 `context`，模型那一侧的换目标、等重试、用量归 `model-activity`（一次调用记账归 `model-dispatched`），入站可疑归 `inbound-flagged`，护栏收工归 `run-tripped`。只留种类、名字、计数和机器码，正文、题目、回答、参数一样不抄；认不得的仍标 `unknown`。投影手上只留最近一窗（缺省 1 000 条，`maxEntries` 可改），每一条照样交给 sink。
2. **分轨。** 审计 vs 指标。追踪只读。
3. **稳定错误。** 机器码 + 有界上下文 + causeRef。Host 诊断不穿透到 App/模型。
4. **隐私。** 可隐藏推理等。会话级开关见 Session；这里管对外投影。
5. **用量查询入口。** 数字来自 Model，不做计费。
6. **发布清洁。** 包无密钥、无测试垃圾。

## 应有 / 以后（不在任何切片 MVP 内）

- 应有：卡片事件。引擎级声明，无渲染。

## 正常、失败、取消、恢复

- 正常：App 能按 Run 看到脱敏时间线。
- 失败：投影缺失时明确不可用，不编造事件。
- 取消与恢复：跟随 Session 和副作用终态。

## 对照旧版与参考

- 旧版统一 trace/审计、稳定错误码；Pi typed telemetry。
- OpenAI Agents 追踪只读、默认不把密钥跟快照带走。学只读。不学把遥测回写执行账。
- 不恢复工单证据链、需求编号追踪账。

## 怎样才算这块可用

App 能订阅一次 Run 的安全摘要，错误无密钥和无裸路径。指标挂了不影响写入是否发生。

**exporter 槽**（2026-09-30）：`slots.exporter` 装一份 `AuditExporter`，每一跑的脱敏时间线投影与 Runtime 自身的失败记录成批交给它往外送；**仍是只读投影**，送出前再过一遍 `redactAuditEntry`（绝对路径、密钥样式一律 `[redacted]`）；exporter 炸了只记 `exporter-failed`、不改业务结果、不递归导出；后台钩子挂了、超时了或说了 `deny` 记 `hook-detached-failed`（只有钩子 id、触发点、结果码）；不装就是 `unavailable`、零调用。内置 `createLineExporter({ emit })` 只做 JSON Lines 序列化，I/O 由 App 出。证据 `observability-exporter.test.ts` / `.live.test.ts`。
