# Coding 消费：命令回执与工具结果状态

## 当前问题和结果

修复前，Molis Work 正式 Coding 入口已能批准文件修改，命令检查尚不可用；SDK 的 Host 命令回执有退出码、取消和输出，但 Agent 的公开持久记录只有工具文字，消费方无法在重启后诚实呈现检查结果。当前命令审查和回执已接通，验证边界见文末。此项是当前已授权 Coding 消费的前置修复，不推进其他场景。

引用：`docs/product/requirements/scenarios/coding-agent.md`、`docs/product/requirements/engines/agent/loop.md`；模块 Contract 为 workspace、tool、model、composition 的 README。

## 合同与边界

- 原 Host → WorkspaceMutator 仍是命令执行和回执主人；审批、授权根、取消、超时、未知副作用语义不变。
- 内置 run-command 收到真实回执后，装配根把完整结构化内容存入既有 Resource，再在同一 Run 发 `command-receipt` 引用事件。事件带 callId、commandId、effectRef、receiptRef；不内联输出。原 Session 账负责持久化及回放。
- Resource 文档为 `workspace-command-receipt` v1，含授权根引用、executable、argv 与原 WorkspaceCommandReceipt。退出码未知保持未知，取消与超时独立，非零退出不等于工具传输失败，更不自动判断测试是否满足需求。
- ToolCallRequest/ToolRunner 可选 callId 仅为关联信息，不是权限或幂等键。直接工具调用无 Run 时不伪造 Run 事件。替换执行器不会获得伪造内置回执的默认逻辑。
- Tool result 新增可选 outcome（returned/failed）与安全机器码 errorCode；Agent 循环使用实际异常决定，不解析可读文本猜测。旧事件缺字段保持未知，消费者兼容读取。
- 正常、非零、停止、工具超时均尽可能保存已取得的真实回执；未派出不伪造命令。一次命令的超时收尾与正常返回共享同一保存 Promise，失败不自动重新执行。进程在执行后落账前崩溃仍按既有未知副作用对账，不声称完整恢复。
- 资源上限沿用 config.resource.publish；Host 输出截断保持标记。内容发布失败不把已执行说成未执行：2026-11-29 起（113-7 `A-09`）它不再让 Run 失败、也不锁对账——命令跑完了、结果在手上，不是真未知；`run-command` 照常交回结果，观察开头是一句「receipt: not saved」并说清不要因此重跑（观察过长被截时只留开头），`ledgerFailures` 记一条 `ledger-write-failed`，不发 `command-receipt` 事件。副作用链上那一笔的回执不受影响。密钥脱敏继续由既有 Host 与资源边界承担。

## 修改范围、复杂度与四层

允许 SDK 既有 tool/model/agent/workspace/composition 模块、公开出口、相关测试和本文/模块 Contract/唯一队列。App 只在其 adapter/合同/既有命令及审查界面消费。无需新模块、新存储或新的执行器。恢复用原资源和事件，不把 App 索引改成第二份执行账。

硬边界是 Host 真值、授权、单条副作用链和归属；实现仍由现有 host/tool-executor 槽替换；阈值沿用现有 config；模型、任务方式和批准操作仍由 App UI 决定。无新 SDK 配置或用户设置。

## 验证与完成界限

### 实操追加：超时诊断保留已有输出

MiniMax 正式 Coding 实操发现：SDK 已保存超时前的 stdout，但既有检查诊断仅向模型提醒 `exited ?`，导致模型无法利用已有证据。复用 EvidenceLedger → diagnostic reminder 原链路，按真实 stopReason/timedOut/cancelled 给出停止状态，并附已取得的双流数据。输出是明确标注的不可信任务数据，转义提醒定界符；长度沿用现有 reminder 上限与截断标记，不扩充系统权限、不新建回执或错误协议。工具仍报告 TOOL_TIMEOUT，未知副作用的对账错误不降级。真实 Node 超时测试须核对下一轮模型请求确实收到部分输出，App 必须使用重打包版本重新实操。

SDK 定向覆盖真实 Node 进程的成功/非零/取消/超时与重建读取、未派出零回执；执行类型、构建、完整 SDK 测试及干净打包消费者验证。Molis 实际依赖必须换成带本改动的包，并运行其四项检查；最后从正式 UI 用 MiniMax 完成批准命令、读输出、失败恢复和重启。只完成 SDK 不算 App 完成。

当前：已实现 SDK 原账回执和结果状态；真实 Node 成功/非零/取消/重建、超时有序收尾及存储失败停止已验证，消费 App 指定命令路径已实操，整个 Coding App 的最终验收仍未完成。

全量验证发现浏览器 fixture 在 DevTools target 刚出现即读初始空页，造成 scope 为 null；只补测试夹具等待指定文档完成，保留实际浏览器和原断言。网络两项失败在未修改的基线同样因本机 DNS 解析到保留地址而失败，不能计作通过。


SDK 验证：类型/build 通过；最终全量3210项，3188通过、2项基线网络失败、20跳过（`/tmp/prologue-coding-receipts-verified-all.log`）。真实浏览器夹具等待原页面，关闭时释放自身连接，全部原浏览器断言通过。干净 npm 安装包公开消费已验证真实 Node 非零退出、stdout/stderr、资源与 Session 重建读取、零重执行。Molis 已引用独立命名 vendor 包并消费工具结果状态；命令审查/回执界面已通过 MiniMax 正式入口验证成功、非零、主动停止、超时；四类回执在真实进程重启后逐字段保留。不能将指定命令路径通过称为整个产品完成。

追加输出反馈修复：类型/build通过，全量仍3188通过、2项基线失败、20跳过（`/tmp/prologue-command-feedback-all.log`）。真实30秒Node超时测试确认下一轮请求包含停止原因和已收到输出；干净 npm 包消费同样通过，Molis 实际依赖已换为 `prologue-sdk-0.0.0-rc.1-command-feedback.tgz`。MiniMax 正式会话 `e5bb8e3d-1fc3-413d-be98-027eb0a3667c` 用相同45秒脚本复测，模型正确利用 STARTED stdout 并说明 timeout/退出码未知，未重试。App 四项完整回归在其 spec 记录，不以本合同代替。
