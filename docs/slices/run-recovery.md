# 重启后仍能找到未结束的 Run

状态：2026-09-11 已独立验收并集成。持久 Run 的开始记录、终态提交、只读恢复及通知顺序已功能可用；最终证据见文末。Effect/Pending/完整 Review 和 消费 App 真桌面恢复不在本切片完成结论内。

## 用户结果、依据与现状

依据 kernel/session/run.md、modules/observability/open-work.md 及 消费 App run-controls 父项。用户重启后能找到未结束任务属于哪条 Session、何时开始；已落定的 Run 继续按原引用回放，启动和查询本身零模型、零文件写入、零命令重放。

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

运行 SDK build：./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json；定向 Vitest 跑 Run 恢复、会话生命周期/对话/观测/关闭与已有 Agent 控制。主会话独立重跑 restart-public.test.ts 的非终态 Run 场景；其他三项仍属于后续 Effect/Review 恢复，不以它们未通过伪装本项阻塞已解决。真实 消费 App Tauri 恢复留在父项最终完成门。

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

本切片已验收并集成 13 个合同内代码/测试文件，原仓 SDK 重建通过。完成等级为持久 Run 与只读恢复入口功能可用；不代表 Effect/Review 或 消费 App 真桌面恢复完成。

| 完成门 | 结果与证据 |
|---|---|
| 开始提交与终态边界 | 通过。主会话真实 Node 存储拒绝开始记录后模型为零，明确新请求仍可工作；挂起实际终态提交期间，新旧订阅者均收不到 completed，成功后各收到一次，拒绝后有稳定记账错误且历史读失败。 |
| 强杀与原引用恢复 | 通过。公开列表确认后 SIGKILL 自有子进程，新 Runtime 找到同 Run/Session/Host 开始时刻，来源去重；终态、临时 Session、跨 App/Session 隔离由 SDK 真实进程与会话回归验证。查询没有模型、命令或目标文件重放。 |
| 损坏与清除交错 | 通过。真实 Run 元数据损坏报告 unavailable(kind=run)；开始提交被挂起时清除 Session，迟到提交不会驱动模型或留下 Run 正文与恢复项。 |
| 通知顺序与订阅历史 | 通过。实际文件读取一次、持久工具结果一次；三位实时观察者，以及在 prompt/tool-result 历史回放中暂停的新观察者均按顺序收到每条事件一次。失败基线实际观察到了重复和插队。 |
| 消费兼容与构建 | 通过。最终 SDK 7 文件 120 项定向回归、主会话 6 文件 9 项独立真实 Node 验收。消费 App 原仓类型检查、37 文件 299 项测试、前端构建通过。旧终态提交夹具曾拦住新增开始记录并超时，已仅收窄夹具至真正终态，三个原断言通过。 |
| 最终桌面恢复 | 未运行；留在 消费 App 父项。Native 本轮未修改，未重复原生测试或打包。Effect/Pending/完整 Review 恢复仍开放。 |

独立命令：候选 消费 App 中运行 `./node_modules/.bin/vitest run --config ../acceptance/vitest.config.ts run-event-reentrancy-public.test.ts run-event-history-public.test.ts run-start-durability-public.test.ts run-unavailable-public.test.ts run-purge-start-public.test.ts restart-public.test.ts -t 'one real tool|a late subscriber|a rejected durable|a completed event|a durable Run|purging while|a killed nonterminal'`。其余三条 Effect/Review 重启用例在此命令中跳过，不记为通过。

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

两条关键断言各做过变异测试：当成空集红（`subagent-uncertain-effects.test.ts`
里那条对照用例证明空集那一路真的走得到「跑完了」，两条一起才说得清分得开），
仍然拦住建 Runtime 也红。

## 2026-09-20 Molis 消费：中断轮次的显式核对与收口（进行中）

当前真实缺口：Molis 重启后能找到中断 Run，却没有公开入口把权威核对结果收回原 Session；输入框只能永久阻塞。原未结束 Run 只保留开场事件，不能补造丢失的流式文本或完整工具账。

本次扩展由当前 Molis Coding Goal 授权，在 `codex/molis-coding-receipts` 完成并让 Molis 实际消费；上文历史切片的 writer 与文件冻结只描述当时验收，不用于改写本次用户授权。

- Session 继续拥有 Run 记录和会话目录。提供只读核对与显式收口公开入口；收口在原 Run 留下中断失败和核对事实，原引用不变，绝不伪造 completed。原 Run 与 Session 目录一次 CAS 提交，重试不重复历史。
- Effect/Pending/Host 拥有执行事实。只接受已有 Host 派出证据；未派出的遗留审批/问题可取消，已知执行结果保留，未知结果或读取失败阻止收口。没有“我看过了，所以当作没发生”的按钮。不通过新执行来探测旧副作用。
- 有活动 Run 或活等待者时拒绝恢复，不接管仍运行的任务。App 以既有单进程服务、会话启动互斥和准确 Run 引用调用；UI 不提供任意状态/回执写入口。
- 已核对事实作为有来源的运行时历史进入下一轮；保留原任务，明确缺失的过程及用量，要求重新读取当前文件后决定行动。用户从原会话明确发送新任务，收口本身不自动调用模型、工具或重放写入。
- Molis 在原结果区展示操作状态与阻塞原因，提供核对/收口动作；未接完整恢复的情况继续明确拒绝。沿用原 SDK、审查、草稿、Prompt 分层及三栏，不新增恢复数据库、调度框架或全局仪表盘。

验证：真实子进程强杀前确认 Run 存在，重启后公开入口核对并收口；已写入/未批准/未知、活执行、跨 Session、重复点击、存储失败与跨重启必须区分。最终 SDK 包实际被 Molis 消费，从正式产品入口用 MiniMax 完成中断、核对、保留任务与继续，检查副作用不重复。工程与产品证据分别补写；进行中不等于通过。

消费实操发现：原问题与未提交草稿保留后，MiniMax 仍将历史里的“未回答”误读为“还未提出”。恢复投影必须明确列出问题已提出、等待已结束、没有提交回答；缺失流式事件不能证明动作未发生。沿用原 Pending 的来源读取口与 Run 核对事件，取消/过期问题保留原引用。该语义只进入有来源的运行时历史，不伪造工具调用或用户回答，不新增执行状态。验证包含真实强杀后继续执行的模型请求内容，以及 Molis 同模型复验；完整流式账仍属后续缺口。

2026-09-20 工程复核：SDK build 与完整类型检查通过；恢复、会话对话和续聊定向 29 项通过，包含真实 SIGKILL 后实际下一轮模型请求对问题事实的读取。全量以 `pnpm exec vitest run --maxWorkers=4` 完成 3239 项：3217 通过、20 跳过、2 个原有代理 DNS 拒绝失败，失败名称与 approved-receipts 基线一致。默认满并行运行曾出现后台输出游标夹具抢跑、命令超时时长受负载影响；前者改为真实进程握手，后者保持原断言由有限并行全量复核。没有放开网络门禁或将已有失败记为通过。
Molis 实际消费 run-recovery-v3 包，500 个构建文件与 dist 和安装目录一致；正式 UI 已验证审批前/写入后强杀、核对结束、保留问题与草稿且没有重复文件写入。MiniMax 在积累错误总结的旧任务仍有误读反例；消费 App 统一基础提示证据规则后，独立任务从提问、强杀、收口到两轮继续，正确区分已提问/已关闭/未收到回答，没有将草稿当作指令。再次重启后完整产品投影相同。这个指定路径实操不覆盖旧历史纠错或长任务质量。完整流式正文/工具过程持久化尚未实现，整个 C9 继续进行。

## 2026-09-20 接续：已显示的运行过程要经得住强杀（实施中）

实际问题：当前 Molis 强杀后，已显示的正文、read 结果和 ask-user 调用消失，仅剩开场、独立 Effect/Pending 核对事实；模型因此容易错读操作历史。必须补原 Run 账的持续持久化，而不是继续用提示词弥补缺失记录。

- 主人和调用链不变：Run 收事件并控制发布顺序 → Session 写现役 RUN_KIND 加密正文 → Host 原存储/CAS。同步驱动不直接碰存储；同一 Run 的快照写入串行，写入期间合并后续事件，不每个 token 创建独立记录或并发写主人。已经向订阅者发布的事件前缀必须已持久化（2026-11-30 起只对边界事件与终态成立，流式文字先推、晚于它存下，见文末「流式文字先推后存」）；终态等待此前写入，不被迟到的过程快照覆盖。
- 存储写入失败就取消执行并报告账本失败，不继续发布未保存内容或假 completed；已保存的前缀仍可恢复。临时 Session 沿用现有不落盘语义。删除与写入互斥，CAS 不得重新创建已清除记录；加密、隐私及应用/会话归属保持。
- Session 增加只读 `readRunProgress(runRef)`，只返回非终态记录的持久前缀，不将它放进终态目录或允许 replay 冒充完成。消费 App 重开中断任务时先展示这个前缀，仍要走显式核对/收口；未知副作用不因正文存在而解除阻塞。
- 核对事件区分旧 `opening-only` 与新 `durable-prefix`。收口保留真实前缀、工具调用/结果、用户补充与已报告用量，不伪造缺失尾部、工具结果、完整用量或结束时刻。已结束问题从原 Pending 读取；后续模型依原事件与核对事实继续，零重放。
- 硬边界：持久后才发布（2026-11-30 起限边界事件与终态）、单一 Run 写主人、终态不可复活、未知不重放。沿用现有 Host 存储适配器，不新增插件或持久配置；用户仍只在 App 点核对/结束/发送。App 的恢复文案、未提交草稿和呈现归其自身。
- Agent 循环通过 RunDriver 的 `flushProgress` 窄口，在工具交接和下一模型边界等待已产生记录保存、发布；避免执行抢跑，使订阅者针对工具结果请求的暂停/停止仍能在原安全边界生效。Run 仍独占写账，循环不接触存储。对应修改覆盖 agent/core/loop、composition/core/runtime 的既有装配。
- 终态一旦提出，Session 立即追踪其待提交 Promise，包含前序过程保存的等待；此时读取后续会话历史必须等待收口，不能把尚未开始的终态写入误当作没有历史。仍用原 pendingCommits，不另存状态。
- 修改范围：session/core 的 Run、Session、run-journal/records/recovery/conversation 及公开类型；Model 恢复事件的明确来源枚举；必要 SDK 行为测试与真实子进程夹具。Molis 只改现有 SDK 适配、恢复呈现、依赖包及对应行为验证，不新增恢复数据库或页面。
- 验证：真实 Node 子进程在订阅者收到正文/工具结果/补充后 SIGKILL，重启逐项对比持久前缀及收口后历史；挂起/拒绝持久写入验证发布边界、终态顺序、取消、清除交错与不重复。正式 MiniMax 从 UI 强杀、重开、核对、继续；构建、类型/边界与全量基线比较，实际 SDK 打包消费核实。大量模型协议事件下检查串行合并，不靠长睡眠判断持久完成。

当前工程复核：SDK build 与全量类型检查通过；恢复/会话生命周期/有序历史/用量定向 65 项通过。最终 `pnpm exec vitest run --maxWorkers=4` 为 3243 项：3221 通过、20 跳过、2 个原有代理 DNS 拒绝失败，没有新增失败或类型错误。保留了历史读取的原回归断言并修复终态等待的跟踪时机；用量取消用例改为 Provider 真实保持等待、收到第一笔用量后取消，不再假定持久发布与同步协议返回之间没有延迟。对应日志 /tmp/molis-run-journal-sdk-all4.log。
Molis run-journal 初版正式 MiniMax 实操已覆盖读取 README、正文、ask-user 等待、强杀、原会话恢复、核对结束和下一轮只读历史问答。正文、工具读取结果、两份草稿与已报告用量保留，下一轮正确识别已读取文件及问题已关闭未回答，没有重复工具操作。最终含终态等待跟踪修复的 v2 已实际打包消费，500 个 dist 文件与 SDK 构建和安装目录一致；同一会话再读取 cart.mjs、提问等待、强杀、核对与继续，保留新轮持久前缀且旧两轮不变，续聊无工具重复且正确说明公式和问题状态；再次重启后四轮完整产品投影一致。Molis 最终 build/boundary/typecheck 通过，全量 1333 项为 1279 通过、49 个原有同名失败、5 跳过，零新增。运行中 steer 持久化尚未装配，不宣称完整连续性完成。

## 2026-09-21 接续：运行中补充要求的收到、应用与重启（实施中）

当前真实缺口：AgentControl.steer 只有内存字符串队列，Molis 收到 HTTP 成功便清空草稿，Run 历史没有用户原话。模型以正文直接收工的路径也未检查排队要求。用户已提交的新要求可能无声丢失。复用原 Agent 控制队列和 Run 加密事件账，不新增消息数据库、任务体系或调度层。

- Control 同步验证本 Run 仍活动、排队并分配本 Run 内编号；Runtime 从 Host 读接收时刻，将用户原话作为带 steerId 的 prompt 写原 Run，等待持久发布才完成异步 steer 回执。未装持久层的直接 Control 仍可同步排队，返回已完成 Promise；调用方需要可靠收到时应 await。
- 模型边界等待正在接收的要求保存，再按顺序纳入当前上下文，并记录 steer-applied。这里的应用仅表示加入后续模型上下文，不证明模型已遵循、任务已完成或副作用已撤销。已派工具照原权限/回执收尾；后续请求使用新要求，配置和授权不扩张。
- 正文直接收工前等待过程发布及接收写入，再检查队列；有新要求就保留本次已产出正文并继续下一圈，不能 completed 后遗落队列。最后一次检查和终态迁移之间不 await。来晚的要求明确拒绝，App 保留草稿，不自动另开 Run。
- 存储失败不报已收到；沿用 Run 账失败停止和原草稿恢复路径。停止/中断保留已接受但尚未应用的用户原话，旧 Run 不自动复活。事件顺序、会话归属和隐藏推理边界保持，后续会话历史从原 Run 账读取。
- Molis 在原对话中呈现补充原话及“已收到，等待后续处理 / 已加入后续上下文”，中断后没有应用事件只能标“已保存，未确认应用”；通过既有控制 HTTP 路由 await 回执后清草稿，仍以原问题卡回答等待，不把补充当问题答案。
- 修改范围：agent/core/control、loop；composition/core/runtime 装配；ModelEvent prompt 可选 steerId 与 steer-applied；Session/Context 必要历史投影及既有 README；Molis 控制 Port、事件投影、用户消息状态 UI、SDK 依赖及相应测试。沿用原 Host/存储/副作用插件，不新增配置或用户审批。
- 验证：保存挂起/失败不得抢先确认或消费；同轮两条要求原序保留；终态竞争、停止、等待问题期间、强杀后未应用要求；下一模型真实请求与重启后的续聊历史应保留原文及应用事实。正式 MiniMax 从 UI 补充、核对可见状态、停/续/强杀；打包实际消费、必要门禁和全量基线比较。未验证部分如实保留，不宣称用户验收。

2026-09-21 实现复核：Control 接收串行，暂停期间提交后恢复也等待保存；Runtime 将带 steerId 的用户 prompt 写入同一 Run，模型边界写 steer-applied。会话投影与后续 Context 保留原话、应用事实和终态未确认项，不当作问题答案。正文发布的订阅者连发两条要求时，同一 Run 实际发起下一次请求，顺序及已输出正文保持；持久写入挂起/失败时回执不抢跑，失败停止后续生成。真实 Node 子进程在 ask-user 等待时提交两条、收到回执后强杀，重开与新模型请求均保留原文及未确认事实。

SDK build、完整类型检查通过；最终全量 3250 项：3228 通过、20 跳过、2 个原有代理 DNS 失败（/tmp/molis-steer-sdk-all2.log），零新增失败。初次全量暴露旧测试直接消费尚未保存条目；该测试改为在暂停边界 await 两条接收回执再逐条取出，保留原有顺序断言。Molis 实际打包消费 durable-steer，500 个构建文件与 SDK dist 和安装目录一致；正式 MiniMax 在同一会话完成两条补充、回答后按要求只读 cart.mjs、另一轮补充未应用时强杀、核对并继续，正确说明已应用/未确认应用/问题未回答，零恢复工具重放；主动停止后待应用补充也保留。整个 C9 和长任务质量仍进行，消费端完整门禁和实际入口见 Molis 原 spec。

## 2026-11-30 流式文字先推后存（`D-62`，113-7 R4-20）

问题：每条事件（含每个 `text-delta`）都要等这一跑整本账重写一次（读、全量序列化、加密、提交）才推给订阅者；一个字的延迟是一次全账写，总写量随事件数平方增长。

- **发布顺序。** 只有 `text-delta` 与 `reasoning-delta` 进账当拍就推；其余每一种事件（完整名单见 [session 模块合同](../../packages/sdk/src/session/README.md#run-持久生命周期合同)）存下才推，终态仍等整本账提交。事件在账里的下标就是序号，进缓冲那一刻定下；边界事件未存时排在它后面的流式文字也等着，现场流与回放逐条相同。
- **落盘形状。** 过程改为只追加的过程块：新存储种类 `run-blocks`，每块一行、CAS 新建、正文加密，明文元数据只有会话、跑、起止号；与「消费注入」同一笔 `commitBatch`，写前在会话写链里核对 Run 记录未收场、会话未清除。只有流式文字待存时攒到约 8 千字才写一块；边界事件、`flushProgress`、封口立刻写。没并的字节追上 Run 记录本身，或没并的块数到 `max(32, 已并条数 / 8)` 时，从内存里的账并回 Run 记录（元数据加 `through` 与 `nextBlock`；旧的未结束记录没有它们就按正文条数、第 0 块算，零迁移）再删块；并块失败不算写失败，留着块；这一跑第一次失败经 `onLedgerFailure` 记一条（只有跑的身份与错误码），之后没并的块数翻倍才再试。停放、终态、恢复收口同样并回，并按块号直接删块（不在也算删掉）。块按块号连续读、起止号首尾相接；接不上读到断口为止，并经 `onLedgerFailure`（停放时进 `ledgerFailures`）报一次 `STORAGE_RECONCILE_REQUIRED`，只带跑的身份与断在第几条，不带正文——判据只看已读到的块和下一个块号，不整种列块。读与并块并发：并过的块留两代再删；读完再核 Run 记录，版本没变才认断口，版本变了而块链没断、停下的块号不在新记录起点之前就照收，否则从头重读，不当断口、不外抛。重读 3 遍仍跟不上：`Session.readRunProgress` 最后一遍排进会话写链读；跨 Runtime 的读者得到可重试的 `STORAGE_UNAVAILABLE`，不报断口、不交回变短的前缀。「这一号不在、下一号在」时再看一眼这一号，免得把正在写的两块当断口。已终态的 Run 再收口只解记录正文，不读块。收口那一笔以 CAS 新建占住下一块号（栅栏）：另一台 Runtime 上还在写的那一跑落不下下一块、以账失败收场，它若抢先写下则收口整笔失败、重新核对；读到断口时不放栅栏（那个号可能正被接不上的坏块占着），照读到的前缀收口、坏块按号删掉；栅栏留着，清除会话时一起清。并回之后、删块之前崩溃留下的旧块块号在 `nextBlock` 之前，读不到；收场、恢复时删，清除会话连同它们一起清（只有这里整种列块）。已终态的 Run 记录不变，导出、分叉、回退、检索不读块。**不改 Host 合同**：只用现有 `commit` / `commitBatch` / `discard` / `list`（Node 与 Tauri 已对齐），没有动 Rust。
- **崩溃窗口。** 崩在「推了还没存」之间：丢的是已推未存的那一段——正在写的那一块，加它之后攒下的流式文字（不加背压）——没有外部副作用，不进对账态；重开后 `readRunProgress` 是崩溃前已推内容的前缀，收口照旧。持久水位就是 `readRunProgress(run).length`。
- **失败、取消、清除。** 块写失败与原来一样：Run 以 `SESSION_LEDGER_COMMIT_FAILED` 失败、驱动取消，写没写上说不清的那一块收场后一并删。写块挂起时取消收成 `cancelled`，推过的片段全在回放里。清除与写块交错：写块排在写链里，清除后再写会被拒，盘上不剩块。终态与封口后进来的事件不推也不写（`C-09`）。
- **写量与读量。** 两条并块门都随账长长，每次并让 Run 记录至少长 1/8，整份重写的总量是几何级数，总写量摊还线性：流式文字为主时约为终账字节的 4 倍（块各写一次 + 倍增并块 + 终态一次，实测 3.7 倍），全是边界事件、每块一条时约 11 倍以内（实测 1500 块 9.9 倍；原来每 32 块整账重写一次，随块数平方长，1000 块约 17.7 倍）。代价：恢复、续读要读的块数上界随账长长，最多 `max(32, through / 8)` 块——只在并块成功时成立，一直并不成时只剩写量线性（并块按块数翻倍退避，尝试次数随块数对数长）。
- **例外（改前就有）。** 终态那一笔写不下去时（多半紧跟在过程写失败之后），还没存下的边界事件会随失败的终态一起推出去，`replay` 里不会有。
- **没做的。** 首字前其余几次串行写与 `onSteer` 刷盘合并（`OM-C14` 余项）不在这一刀。
- **验证。** `streamed-progress.live`：真实 Node 子进程在一块写挂住时（已推未存）SIGKILL，重开后 `readRunProgress` 等于盘上内容且是已推内容的前缀，没有一条边界事件先于落盘被推，收口后没有剩块；终态后迟到片段不推不写；写块挂起时取消；并回后删块前崩溃读回无重复、块元数据只有身份与起止号；确定性写量：流式为主 ≤ 5 倍、全是边界事件上千块 ≤ 12 倍终账字节；人为删掉中间一块时 `readRunProgress` 停在断口前、诊断报一次且不带正文；并块与循环读交错时每次读到的不少于读前已推的边界事件、不抛错、不误报（去掉版本复核时这条必挂）；并块失败 Run 照常收场；已终态再收口时残留 0 号块不误报断口。`session-lifecycle` 原「写挂起时不发布」改为「挂起期间流式文字已推、边界事件不推，已存的是已推的前缀，终态回放等于已推」，清除交错补断言不剩块。Tauri 真实 Host：未跑。
