# 真实打断、熔断与未知副作用收口

## 2026-09-30 补充：真实传输、真实命令上的证据

内存 Host 上的 `agent-control-settlement.live.test.ts` 之外，补两份真实 Node Host 上的回归：

- `agent-control-settlement-node.live.test.ts` 4 条：回环真实 HTTP 流上半句时打断（连接真的被掐断、纠正进下一次请求、半句不回放、同一 Run 跑到 completed）；静默流上打断不等下一帧；取消优先于打断；真实 `node` 命令跑了一次而 Host 回执丢了，Run 以 `EFFECT_RECONCILE_REQUIRED` 收口、同批下一条没跑、不可重试、同会话对账前不能新起 Run。
- `circuit-breaker.live.test.ts` 3 条：熔断是持久的独立终态（不是 failed / completed，发出之前判所以之后零请求，重开后回放仍是熔断、不被列成未结束）；同一条会话在明确的新指示下再起 Run；子任务在自己的循环里熔断，终态独立、并发名额放开。

变异验证（改一处、对应测试变红、随后从 git 还原）：打断当成普通排队、未知结果不止步、对账前允许新起 Run、终态名单去掉熔断、晚一次才熔断、子任务不放名额。取消到 Host 的那一步由好几层共同保证，只去掉两处不变红，这是纵深不是缺口。

## 全量分包复查补充

完整 suite 检出 context/conversation 对 session/core/run 的类型 deep import，并形成 context ↔ session 依赖环。Context 只消费主人已提交的历史事实并编码 state，不拥有或判定 Run 终态；其窄输入使用状态文本，不反向导入 Session，也不复制终态联合或搬迁 Session 分类器。修复仅该输入类型，运行时语义不变；以 live-tree 边界、历史上下文行为、类型及完整 suite 验证，不放宽结构测试。

2026-09-16 Flyleaf V0.1 全规格复查及 Harness 对照发现；属于现役 Agent/Session 执行合同回归，不推进后续场景。依据 agent/control、agent/circuit-breaker、session/run、effect-policy 的明确终态和未知不重放要求。

## 独立证据

从隔离候选构建并 npm pack 后，在无源码别名的消费者中调用公开 SDK：

1. `interrupt.mjs` 使用真实 Node Host 与显式开放的本地 HTTPS 流。收到首段正文后 `control.steer({text,interrupt:true})`；实际一条请求后 Run/control 均 cancelled，纠正未消费。测试准备曾因 HTTP 不符合 Session 要求、未显式开放 loopback 而被拒；那是正确安全行为，不是产品缺陷。最终 HTTPS/明确 loopback 的实际断言失败才是证据。
2. `circuit.mjs` 通过公开 MemoryHost 脚本让 read 同一缺失文件持续失败。收到 circuit-tripped 后控制面 stopped，Run 仍 running，未发终态。循环已退出且不能再 steer，实际消费者不能释放活动槽。
3. `unknown-effect.mjs` 使用真实 Node 命令在独立项目内将 count 加 1；Host 适配仅在真实执行后模拟回执丢失，抛已有 EFFECT_RECONCILE_REQUIRED。底层持久记录正确进入 reconcile-required，循环却把错误当普通工具结果继续，第二次相同命令执行后 count=2，Run/control completed、canRetry=true。此项证明同 Run 重做，不把尚未复验的跨 Session 情况当事实。

临时消费者在 `/private/tmp/flyleaf-v01-completeness/sdk-consumer/`，只用测试自签证书与假凭据，不接外部 Provider。原有 M3 配置和凭据不变。

## 关键决策

- 停止本轮模型生成与取消整个 Run 分开。interrupt 通过 control 订阅及时中断当前模型请求，不能等待下一帧才处理；清理订阅/当前把手，不能迟到取消下一请求。准备中/首帧前/正文中都支持；在没有当前生成的安全边界到达的纠正直接加入下一次请求，不误废掉已经带纠正的新响应。
- Host 因 interrupt 返回 cancelled 时，不向 Run 提交 cancelled 终态；抛弃该轮未提交正文/原生块，消费 FIFO 纠正并继续同一个 Run。已发出的工具调用事件必须有明确未执行的中断结果，不能留下悬空事实或执行被打断的候选工具。真实 Run.cancel/stop 优先，仍终结父子且不能被 interrupt 复活。
- 熔断保留 `circuit-tripped` 独立原因，不改成普通 failed 来迁就消费者。Session/Run 将该事件识别为终态，持久恢复一致；control 保持 stopped；Runtime、子任务、活动集合和消费层按同一个公开终态语义收口。现有护栏 `tripped` 也必须释放执行资源，不能因另一个漏分支继续挂住。优先复用现有 terminal 判定窄口，不在每个模块再维护漂移名单。
- 工具抛 EFFECT_RECONCILE_REQUIRED 时保留工具结果与底层 Effect 事实，立即 `control.markReconcileRequired()`，Run 以已有稳定错误码失败收口。停止同批余下工具和后续模型派出；未执行调用要有占位结果。不自动重试、不写成 cancelled 或 completed，不将未知说成没发生。
- 核对同 Session 显式续聊的现有恢复入口。该 Session 仍有未对账副作用时，新 Agent Run 不能将它自动重试；该检查适用于 history 为 session 和未传 history 的两条公开启动方式，历史装配开关不改变副作用归属；使用执行主人已有 recovery/reconcile 事实作为前置检查与可操作错误，不在 Agent/宿主建立第二本账。对账确认后才能继续。不同 Session/已确认完成操作不因这个检查被误封。

## 边界与允许路径

单一 writer 串行：packages/sdk/src/agent/core/{loop,control}.ts；session/core/{run,run-journal,session,conversation}.ts 与同模块公开入口；context/core/conversation.ts 仅便携 Run 终态投影的联合类型；model/core/types.ts 仅终态事件类型必要调整；对应 api 和 sdk/src/index.ts 只公开必要的既有终态判定；composition/core/{runtime,surfaces,subagent-recovery}.ts 只终态释放、子任务持久状态映射及同 Session 对账前置；orchestration/core/subagent.ts 及该模块 core/api index 只现有子结果/控制收口与必要的单一映射函数导出；kernel/core/error.ts 仅已有失败码接线所需，不引入新类别掩盖原因。相关行为测试及真实 Node 回归可改/新增。若还需别的生产边界，先反馈并更新合同再写。

主会话拥有 docs、Flyleaf 消费适配合同、独立测试和集成。Flyleaf 只补安全状态投影/释放/恢复说明，不拥有终态状态机。Package 清理与 Artifact/UI 实现不与本项交叉修改。子压缩继承另有合同，不能塞进终态补丁。

## 验收

1. 真实网络 interrupt 后仍是同 Run：下一请求含纠正、未提交半句不入上下文、无被中断工具执行，最终 completed；首帧前与静默流也及时生效。并发实际 cancel 仍一次终态并零后续请求。
2. 熔断和护栏均有持久终态与可理解原因；Runtime 活动槽和后台子任务配额释放；原 Session 可在新的明确指示下再起 Run，重启不把已熔断者列 unfinished。
3. 实际已派出但回执丢失：count 只增一次，Effect 仍未知、control 不可重试、Run 稳定错误收口；同批其余工具与后续模型请求为零，用户能经原对账口处理后继续。
4. 现有暂停/继续、普通纠正、写批准/拒绝、父子取消和未知恢复回归保持。声明缺失不能退化放行。
5. 全量类型、SDK build、相关行为和独立安装消费通过；Flyleaf core/adapter 的活动释放与安全投影单独消费验证，最终真实 Tauri 验证受影响可见路径。

完成标准是实际输入/事件/持久状态/外部副作用一致；不以控制按钮值或单一测试返回值当终态证明。

## 第一轮候选复验与补正

完整类型与 build 通过。11 文件/108 行为中 107 通过；MCP 已派出 mutation 取消后未知，原测试期待 cancelled 与本合同“未知优先”冲突，应精确断言 failed/EFFECT_RECONCILE_REQUIRED 与不可重试控制态，保留 request-id 取消和持久未知验证。

实际安装包的 HTTPS 中断（半段/静默）、两种 cancel 竞争和独立熔断终态已通过。真实命令回执丢失现在磁盘只增一次，但同 Session 未传 history 的再次启动仍成功。前置检查必须对两种启动方式都生效；不同 Session 保持可用。

对可替换循环的结束守卫只能在实际取消时报 cancelled；未发终态的正常返回属于驱动合同失败，使用已有稳定错误而不是捏造用户取消。Run 与 control 一致收口，已有准确终态不改写；用受支持的 agent-loop 槽验证，不增第二套终态名单。

## 模块位置修正（候选运行已复现）

第二轮把 orchestration 的终态映射改从 Session 聚合入口导入后，SDK 真实加载触发 DEFAULT_SUBAGENT_LIMITS 初始化循环，定向测试也失败。根因不是缺少兜底值，而是映射的位置造成 orchestration → session → runtime/config → orchestration 的值依赖环。该 helper 的两个消费者都在 composition，它负责把 Session Run 事实映射为 orchestration 子任务报告，归装配层。

将单一映射函数放进现有 composition/core/subagent-recovery.ts（已拥有同一映射的历史对账），surfaces.ts 复用；由 composition 经 Session core 入口取得终态分类。删除 orchestration 中新加的 helper 及 core/api 导出，不能以 deep import、延迟 require、默认值或另一份终态列表绕过循环。允许范围不扩大；重新验证真实打包加载及全套受影响行为。正式仓未集成本候选。

## SDK 候选已通过的证据

2026-09-16 03:22 左右，最终位置修正后完整 typecheck、SDK build、11 文件/109 行为通过。独立 npm pack → 新文件名 tarball 安装，基础磁盘/命令/会话恢复 smoke 和公开类型消费通过；真实 Node HTTPS 半段/完全静默打断均继续同一 Run，两种真实 cancel 竞争均只有一次取消和零下一请求；熔断只有一个 circuit-tripped 终态；实际命令回执丢失 count=1、requests=1、control=reconcile-required、canRetry=false，新 Agent Run 未传 history 也被前置拒绝；公开错误工厂经过实际 compactor 保留错误码/安全原因、没有提交错误摘要。

证据日志为 `/private/tmp/flyleaf-v01-completeness/sdk-control-*.log`、`sdk-control-consumer-results.json`。子摘要继承从此候选串行继续。尚未正式集成、未跑本轮 SDK 全套联合回归、Flyleaf 实际可见消费待接线与真桌面验收；这些未完成项不能用本节通过替代。

## 2026-09-30 补充：流式边收边跑之后

「无被中断工具执行」「余下工具不跑」这两句收窄为：**改世界的工具一笔都不执行**；不改世界的读可能在流里一收完整就提前开跑了（[loop.md](../product/requirements/engines/agent/loop.md)「流式边收边跑」），打断或未知副作用之后它的结果丢弃，账上是 `TOOL_INTERRUPTED` 占位、不是回执，也不回灌给模型。本册两条测试按这一句改（只读调用次数 ≤ 1 / 全是 read，且没有一条 `returned`）。
