# 重启后仍能找到未结束的 Run

状态：2026-09-11 已独立验收并集成。持久 Run 的开始记录、终态提交、只读恢复及通知顺序已功能可用；最终证据见文末。Effect/Pending/完整 Review 和 Flyleaf 真桌面恢复不在本切片完成结论内。

## 用户结果、依据与现状

依据 kernel/session/run.md、modules/observability/open-work.md 及 Flyleaf run-controls 父项。用户重启后能找到未结束任务属于哪条 Session、何时开始；已落定的 Run 继续按原引用回放，启动和查询本身零模型、零文件写入、零命令重放。

独立 acceptance/restart-public.test.ts 的 run 场景：通过公开 SDK 启动真实 Node 存储的 Agent Run，在公开 listOpenWork 已返回该 Run 后杀掉本次测试子进程。同一存储新建 Runtime，原 Session 可打开，但 Run 丢失，列表 items=[] / unavailable=[]。Session 目前只在 recordTerminal 提交 RUN_KIND 与终态目录，非终态只有内存。该证据不是正常 shutdown 或内存重建。

保留同一 Session/Run/事件账、加密正文、隐私开关、临时 Session、终态不可复活、取消及已有工作区/Agent 控制。替换“只在终态首次建 Run 记录”为“执行前建同一条持久 Run 记录，终态更新同一记录”。不新建应用级恢复账或新的任务标识。

## 主人与边界

Session 模块拥有 Run 的持久身份、生命周期事实与事件正文；Host/ScopedStorage 拥有真实存储、加密和应用隔离。composition 只装配 Session 读口与现役 live 跟踪，observability 仍只读分类，不能在查询时改 Run 终态。Effect/Host 继续独立拥有外部副作用的派出和对账。

- 硬边界：持久 Run 的开始记录失败则目标驱动/模型请求为零；跨进程不复活旧 Run、不自动重跑；存储查询失败与确实没有未完成项分开；跨应用/Session 隔离不退化。
- 可替换实现：继续使用已有 Host 存储和运行驱动，不新增后端、租约或恢复框架。
- 应用声明：现役 Session.ephemeral 继续决定是否落盘，不增加新的持久模式或阈值。
- 用户可调：查询与查看原记录；本切片不新增“继续旧进程”、自动补跑或直接修终态的按钮。

本切片不实现 Effect/Pending/Review 资源恢复、不决定未知外部执行的结果、不新建重试尝试 API、不恢复函数闭包、模型连接或原授权根、不修改 Prompt/模型/摘要策略，不触碰 Native/Node Host 实现。

## 冻结行为

1. 持久 Session 在可能开始模型或 Agent 驱动之前，先把真实 Run ref、Session ref、Host 开始时刻、明确非终态状态与初始事件写入现役 RUN_KIND。正文继续走 secureBody，元数据只含安全身份与生命周期事实。开始记录失败通过现役 SESSION_LEDGER_COMMIT_FAILED 明确失败；模型、工具和目标 I/O 都不能抢先发生。常规输入/协议/附件预检保持原语义，不以不合法输入制造一次已执行记录。
2. 非终态记录不能混进 Session.runs 的终态目录，不能由 terminalRuns/replay/导出冒充完成。Run 到达实际终态时更新同一 RUN_KIND 记录及完整事件账，原引用不变；CAS 版本来自真实已有记录，不再固定为首次创建。终态目录继续在完整账成功后更新。
3. 外部完成事件与可回放历史必须有明确提交边界。提交中不能把未持久的完成事件当成可跨进程回放；提交失败走已有 ledgerFailures / 稳定失败表达，不发“已完成且已保存”的假成功。保持取消可收口、事件顺序、终态最多一次、迟到事件无效，不阻塞正常非终态流式增量。内部可调整启动/终态回调，公开 Session/Run 开始、订阅、取消签名保持。
4. Session 模块提供只读未结束记录读口，经 core/index.ts 窄出口给 composition。只读现役 RUN_KIND 并完整分页；每项固定真实 Session/Run/startedAtMs。缺失的旧可选来源仍省略，不倒推时刻。既有版本只有终态账，没有 state 的实际旧记录按其已有终态事实处理，不批量重写历史。
5. runtime.listOpenWork 的 Run 类合并持久记录和本次进程的活动 Run，按同一个 Run ref 去重。Session 创建的模型和 Agent Run 使用同一个归属跟踪入口，终态（含 tripped）离开活动列表；不让 Agent 的晚登记重新挂回已结束 Run。查询不改记录，不调用模型、驱动或目标工具；上次进程留下的非终态只报告缺少终态，不声明旧进程仍在运行，也不猜测有没有外部副作用。
6. Run 类查询损坏/不可读时报告 unavailable(kind=run)，Pending/Effect 两类仍按已有入口独立查询。不能把读失败吞成空列表，也不让一个损坏 Run 令 createRuntime 整体无法启动。跨应用仍由 Host scope 隔离；直接用另一 Session 的引用不能回放这条记录。
7. 临时 Session 的 Run 不落盘，仍能在本次进程取消与观察，退出后明确不承诺恢复。已有完成 Session 的历史、分叉、导出、清除、会话检索和隐私行为保持。清除应涵盖该 Session 已持久的非终态记录，不能留下与已清除 Session 脱离的任务正文；不得在清除后由迟到终态重新创建已清除的 Session 或 Run；不新增清除权限。

## 文件范围与调用链

Session.startRun → Run 同一预检/准备 → Session 持久写口 → 同一运行驱动 → Session 终态提交 → 原事件/历史；恢复 listOpenWork → Session 只读未结束记录 → ScopedStorage/Host。

允许代码：
- packages/sdk/src/session/core/session.ts、run.ts、records.ts、index.ts；可新增 run-journal.ts，限同一 Session Run 记录的开始/结束/读取职责，不建通用 Manager。
- packages/sdk/src/composition/core/runtime.ts：只接上述读口及统一 live Run 来源跟踪，不把存储布局或新状态机堆进装配根。
- packages/sdk/src/observability/core/open-work.ts：仅必要安全错误或注释适配，不改变三类只读合同。

允许测试：
- packages/sdk/test/session-lifecycle.test.ts、session-conversation.test.ts、session-lifecycle.live.test.ts、open-work.test.ts、runtime-preset-shutdown.test.ts、run-todo.test.ts。
- 可新增 packages/sdk/test/run-recovery.live.test.ts 和 packages/sdk/test/fixtures/run-recovery-child.mjs；后者只通过已构建公开 SDK 使用测试自己的临时目录与子进程。
- 若真实受影响测试不在上述路径，先报告具体失败；不得放宽产品断言。

主会话维护合同、需求、唯一队列、独立验收与原仓集成；Grok CLI / grok-4.6 / xhigh 为唯一生产 writer。先完成当前派出取消工作再启动本项，不改共享文档，不 commit/push/merge/发布。

## 验收

- 真实子进程启动持久 Run，公开列表确认后 SIGKILL；新 Runtime 仍列同 Run/Session/Host 时刻，原 Session 可打开，模型/工具/写入计数为零。
- 阻断或拒绝开始记录的 Host 存储提交，真实模型驱动尚未调用；拒绝后返回稳定失败，后续明确新请求仍可工作，不留下假已完成历史。
- 成功/失败/取消/tripped 的实际终态保持，持久提交完成后 SIGKILL，新 Runtime 不误列为未完成，仍按原精确引用回放；取消与终态提交真实交错不能重复终态或复活。
- 临时 Session 不留下恢复记录；不同 App 不可见，错误 Session 引用不能读；查询分页完整，实际损坏读口报告 unavailable 并保留其他类别结果。
- 保留会话历史、分叉/导出/清除与现役 Agent 控制回归；所有 expected 独立于实现，不用源字符串、固定总数或正常 shutdown 代替崩溃边界。

运行 SDK build：./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json；定向 Vitest 跑 Run 恢复、会话生命周期/对话/观测/关闭与已有 Agent 控制。主会话独立重跑 restart-public.test.ts 的非终态 Run 场景；其他三项仍属于后续 Effect/Review 恢复，不以它们未通过伪装本项阻塞已解决。真实 Flyleaf Tauri 恢复留在父项最终完成门。

独立开始持久化失败基线：acceptance/run-start-durability-public.test.ts 经真实 Node Host storage.commit/commitBatch 拒绝 Run 记录，现役 startAgentRun 仍返回 started，而未先返回 SESSION_LEDGER_COMMIT_FAILED。测试只使用合成协议和自己创建的真实目录；后续取消清理。该用例约束的是执行前持久提交边界。

第二项独立真实存储闸口基线：主会话在 Host 收到含 completed 终态的加密 Run 正文提交时挂起 Promise，目标提交尚未完成，Run.subscribe 已收到 completed。acceptance/run-start-durability-public.test.ts 的第二个测试因此失败；释放闸口后正常清理。该用例验证通知顺序，不通过 shutdown 人为刷盘。

## 首轮独立验收与收尾（2026-09-11）

首轮 SDK 构建与 9 文件 148 项定向测试通过；相邻 7 文件 109 项通过、agent-continuation 的一项旧夹具超时。主会话独立真实 Node 验证：开始存储拒绝后零模型、新明确请求可用、终态提交前不通知、终态拒绝明确记账及历史失败、SIGKILL 后原 Run/Session/Host 时刻和去重已通过。首轮候选尚未集成。

以下两项违反原冻结行为，必须收尾后再验收：

- 存储中的 Run 身份元数据损坏（真实 Host 提交 metadata={}）时，listUnfinishedRuns 静默跳过该记录，unavailable=[]。应由 Session 记录读口报告安全失败，不能当空或补造身份；合法旧终态记录继续兼容。独立复现 acceptance/run-unavailable-public.test.ts。
- 初始 Run 记录提交被真实 Host 闸口挂住时清除同一 Session，清除先完成后释放提交，实际模型仍被调用一次，磁盘残留未清除 Run，listOpenWork 又列出该 Run。独立复现 acceptance/run-purge-start-public.test.ts。允许串行等待开始记录再清除，或先撤销开始并清除迟到记录；清除已完成后不得再驱动模型，也不得遗留 Run 正文或恢复项。该要求覆盖真实 await 交错，不以增加几处互相补偿的存在性检查替代同一 Session 的生命周期协调。

新跨模块运行判断函数应通过 Session core/index.ts 窄口提供；composition 不新增对 session/core/run.ts 的实现依赖。现有与本切片无关的导入不借机重构。

允许测试路径补 packages/sdk/test/agent-continuation.test.ts，由主会话修正旧夹具：仅挂住实际含终态的提交，通过 Host 提交入口观察边界；在完成通知尚未发布时发起续聊，释放提交后验证前文完整、通知顺序和模型次数。不能恢复“通知先于持久化”的旧产品语义。独立终态拒绝用例最初引用了公开 SDK 不导出的错误工厂，已改为符合 Host 错误合同的标准 Error/code；原拒绝/事件/历史断言保留，三项持久化用例通过。

本次收尾只修改原允许的 Session/装配/观测实现及其已允许测试，不增加 Effect/Pending/Resource/Host/Prompt 范围，不改公开 Session/Run 签名。主会话一次性汇总当前阻塞，非阻塞清理不在本轮扩展。

## 事件发布回归的根因（2026-09-11）

存储收尾已通过主会话 6 项独立验收，但相邻公开暂停测试仍报告两条工具结果。Grok 将其归因于 Agent 重跑，主会话真实 Node 复现已否定该判断：acceptance/run-event-reentrancy-public.test.ts 通过真实文件读取次数=1、持久 Run 账中的工具结果=1；两名订阅者却分别收到 read/read/pausing 与 read/pausing/read 的前缀。工具和持久事实未重复，通知被重复且乱序。

根因在本切片新增的 Run 发布游标：reveal(published, buffer.length) 调用订阅者期间，暂停回调同步再发 agent-control；published 尚未前移，嵌套发布重读原工具结果。该回归属于原冻结的事件顺序、终态通知和控制兼容性，不能修改 Agent 循环或放宽既有暂停测试。

本次只允许 packages/sdk/src/session/core/run.ts 的发布与订阅逻辑、packages/sdk/test/session-lifecycle.test.ts 的针对性回归。每个订阅者按顺序收到每条允许公开事件一次；重入不能重复、插队或把尚未持久的终态提前公开。保留订阅历史的语义、隐私行为、取消、失败和持久化边界。已通过的开始/清除协调、Run 记录解析、装配接线与其他生产文件不再改动。公开暂停测试和 Main 独立验收只读。

## 历史订阅的剩余重入（2026-09-11）

发布泵修正后，主会话 7 项独立真实 Node 验收全部通过；原公开暂停测试也通过。对原合同中迟到订阅的独立验证仍失败：acceptance/run-event-history-public.test.ts 在真实工具结果已发布后新增订阅者，并在其历史回放回调中调用 pause。真实文件读取为一次，旧订阅者收到 read/pausing，新订阅者却收到 read/pausing/pausing。

同一根因还留在 subscribe：先加入实时监听、再按可增长的 published 回放，新事件先经发布泵收到，又被历史循环再次读到。需要在同一 Run 主人内完整处理历史与实时的交界，既不重复、也不丢失或让新事件越过旧历史。保持同步历史、取消订阅、隐私与终态持久化边界。此为原事件合同收尾，不扩到 Agent 或存储；writer 仍仅允许 run.ts 与 session-lifecycle.test.ts。原有 7 项和新增历史重入由主会话独立复验后再集成。

## 验收与集成结果（2026-09-11）

本切片已验收并集成 13 个合同内代码/测试文件，原仓 SDK 重建通过。完成等级为持久 Run 与只读恢复入口功能可用；不代表 Effect/Review 或 Flyleaf 真桌面恢复完成。

| 完成门 | 结果与证据 |
|---|---|
| 开始提交与终态边界 | 通过。主会话真实 Node 存储拒绝开始记录后模型为零，明确新请求仍可工作；挂起实际终态提交期间，新旧订阅者均收不到 completed，成功后各收到一次，拒绝后有稳定记账错误且历史读失败。 |
| 强杀与原引用恢复 | 通过。公开列表确认后 SIGKILL 自有子进程，新 Runtime 找到同 Run/Session/Host 开始时刻，来源去重；终态、临时 Session、跨 App/Session 隔离由 SDK 真实进程与会话回归验证。查询没有模型、命令或目标文件重放。 |
| 损坏与清除交错 | 通过。真实 Run 元数据损坏报告 unavailable(kind=run)；开始提交被挂起时清除 Session，迟到提交不会驱动模型或留下 Run 正文与恢复项。 |
| 通知顺序与订阅历史 | 通过。实际文件读取一次、持久工具结果一次；三位实时观察者，以及在 prompt/tool-result 历史回放中暂停的新观察者均按顺序收到每条事件一次。失败基线实际观察到了重复和插队。 |
| 消费兼容与构建 | 通过。最终 SDK 7 文件 120 项定向回归、主会话 6 文件 9 项独立真实 Node 验收。Flyleaf 原仓类型检查、37 文件 299 项测试、前端构建通过。旧终态提交夹具曾拦住新增开始记录并超时，已仅收窄夹具至真正终态，三个原断言通过。 |
| 最终桌面恢复 | 未运行；留在 Flyleaf 父项。Native 本轮未修改，未重复原生测试或打包。Effect/Pending/完整 Review 恢复仍开放。 |

独立命令：候选 flyleaf 中运行 `./node_modules/.bin/vitest run --config ../acceptance/vitest.config.ts run-event-reentrancy-public.test.ts run-event-history-public.test.ts run-start-durability-public.test.ts run-unavailable-public.test.ts run-purge-start-public.test.ts restart-public.test.ts -t 'one real tool|a late subscriber|a rejected durable|a completed event|a durable Run|purging while|a killed nonterminal'`。其余三条 Effect/Review 重启用例在此命令中跳过，不记为通过。

没有 commit、push、merge 或发布。公开 Session/Run 签名未变；终态等待持久提交的行为与原冻结合同一致。

## 2026-09-15 补一处：那本账读不出来不拦住建 Runtime

建 Runtime 时子 Agent 恢复要问「哪几条 Run 还没走完」。那一问读不出来时
原来直接抛出去——**整个 Runtime 建不起来**，于是「查不到和没有打开的分得
开」这句话连说的机会都没有：`listOpenWork()` 都问不出来。

改法不是「读不出来就当成空集」——那是这一册最不该有的那一种：空集说的是
「Run 都走完了」，而读不出来时那句话谁也不知道对不对，一次索引损坏会把
**还在跑的子任务全部判成已完成**，而它们的结果没人对过账。

所以 `unfinishedRunIds` 现在是 `ReadonlySet<string> | "unknown"`，
`"unknown"` 让每一笔落到 `reconcile-required`——和这个函数里其余每一条
失败路径同一个方向。

两条关键断言各做过变异测试：当成空集红（`subagent-recovery-unknown.test.ts`
里那条对照用例证明空集那一路真的走得到「跑完了」，两条一起才说得清分得开），
仍然拦住建 Runtime 也红。
