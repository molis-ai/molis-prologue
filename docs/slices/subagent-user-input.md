# 受信 App 向指定子任务发话

2026-11-16：active，待上游评审合入。Molis Work 第 59 批经用户授权的最小上游窗口；实现与定向工程验证完成，消费方产品接线尚未交付。

需求主人是[子代理](../product/requirements/engines/orchestration/subagent.md)及既有输入/幂等合同。消费方需要在自己的子任务对话中提交用户原话，并在回执丢失后查询原请求；无需让父模型转述或另派无关任务。

## 合同与边界

- `Runtime.subagents.send` 收精确 child、父 Session/Run、预期子 Run、请求键与原输入，通过当前子 Agent 的原输入 owner 收下。可信用户输入与父模型的 peer steer 分开；普通发送不启动 Run、不回答问题、不批准权限。旧引用、父子归属不符、已换手或不能确认的执行拒绝，零投递。
- 原输入和回执仍归 Session/Run；按原键和 InputRef 读现有输入索引与进度。`Runtime.inspectIdempotent` 只读现有命令账，区分 absent、pending、completed（包括 undefined 结果）。pending 不重做。消费 App 用 `Runtime.idempotent` 包住 continue，提交稳定 Run 引用，查询时不伪造活控制对象；原低层 continue 的一次调用一次尝试语义保留。
- 继续使用同一 child Session、历史和原权限上限。任务图归属必须核对，原步骤已交回不等于允许绕过换手；接续不修改已结束 Run。续跑结果沿原报告与投递链，去重身份包含具体 Run。父运行/等待获得必要结果，父终态只保留更新，不由子聊天偷偷开跑。
- App 拥有当前用户/项目/安装授权、请求键及 UI；SDK 拥有子身份、输入、尝试、任务图与原回报。组合入口只装配既有窄口，不新增消息账、执行循环或可配置安全例外。

`SubagentHandle.authority` 是派发提交或 SDK 自然交回签发的 `{board,node,generation}` 授权快照。自然交回只取 `handOver` 返回的那次提交代次，人工收回/改派不刷新。既有记录缺凭据仍可读，但可信写入口拒绝，不能从当前 assignee 猜补。可信接续必须传 `continue.expected` 的精确父身份与预期 Run；后续对话保持无绑定的新 Run，不重开原已结束步骤或新建消费方 Work。准备和实际模型派出前复核 authority，换手取消活尝试。

硬边界是精确归属、当前执行、输入来源、权限收窄和未知结果不重放。Host 与现有协议/循环槽保持可替换；本项无新槽、阈值或模式。模型配置沿原 App 参数；用户选择对象、输入和是否继续由消费 App 交来。允许修改现有 composition、orchestration、runtime 合同/实现及其公开导出、相关文档与测试；不改无关模块、CI、门禁或模型策略。

## 验证

评审后收敛（2026-11-16）：后台回报与用户干预通知立即交原 Session 注入区，不把 Delivery 的待投递信封当长期信箱。Delivery 增加自动接收注入的原子入口，首次落盘即 accepted；已接收注入的补交不再受未接收信封 TTL 或 fan-out 约束，普通信封不变。Session 在原 Run 进度与注入队列的同批提交里确认当前 Run 消费，模型边界只收实际加入上下文的数据，不使用会截断的提醒器。父 Session 新一轮也能读到原子任务更新；父终态仅存，不起跑。故障恢复沿原 envelope、Session 回执和 Run 账，不建第二份消息账。允许路径相应包含这条链必要的 delivery、session、model 事件与 agent 模型边界窄口。

SAI-03/04/08：精确子输入、原件与来源、重复/同键异内容、旧 Run/父身份/换手、结束交错；检查实际模型上下文和零错误副作用。SAI-05/10：原命令完成回放、pending/崩溃不重启、同 child 新尝试及历史。SAI-07/09：每次结果只回报一次、父运行/等待/终态及取消兄弟隔离。

先构建/typecheck，再定向子代理、输入、幂等和回报测试；真实 Node Host 持久化/跨进程与干净包消费者走公开入口。真实 Provider 与 Molis 安装包实操分别记录，不用 Memory Host 代替。上游评审合入后才按仓库正式打包流程供 Molis 采用。

2026-11-16 本机证据：`pnpm build`、`tsc -p tsconfig.typecheck.json --noEmit`、公开 API 快照、quality-ratchet、文档链接、`clean-consumer` 通过。相关 55 文件首轮 526/527 通过，唯一失败是 depth 测试把新增 peer 注入当成子任务开场的脚本路由；按来源过滤后，该文件 13 项通过。评审修复临时父 Session 回报后，重跑 user-input、user-input.live、depth、writeback、writeback.live 共 55 项全过；未改的其余定向证据仍有效。干净包消费者 6 项通过，新增实测从 tgz 离线安装，仅按包名导入，走子输入、同任务接续、父回报、关机重开后的原请求查询，零重复执行。

真实 Node Host 的 8 项覆盖进程重启、三处通知写盘故障且超过原 TTL、当前父 Run 的 12 条并发通知、启动快照交错、消费提交失败及取消。临时会话保留原 Session 接收实例，额外覆盖输入通知与结果进入下一轮实际上下文。不新增 Session 缓存、消息账或执行循环。上述模型均为本机 HTTP 协议服务；不声称真实 Provider 质量或 Molis 最终产品体验已验收。全量交 CI，不在本机补跑全量。

最终准入复核还覆盖初始关系落盘窗口：registry 已可列出但 claim 尚未提交的 child 拒绝输入；原关系提交后，输入通知使用 registry 核定的 child 快照，不捕获尚未赋值的派发结果。修复后 user-input（10）、user-input.live（8）与 packaged-consumer（6）共 24 项通过，build、typecheck、quality-ratchet、API 与文档链接重新通过。

## Work 父回报的当前运行消费（2026-11-16）

Molis Work 第 59 批接入时发现：原模型边界只消费带 SDK 子代理附件的已接受注入，普通 Work 回报即使已由 Session 持久接受，也只能等下一次显式 Run。本次将消费资格统一为原 Session 的待消费清单；子代理附件仍只服务原提醒去重。调用链仍是 Delivery.receiveInjection → flush → Runtime.acceptInjection → Session 原写入口，当前 Run 在下个模型边界消费；没有活动 Run 时只保存，绝不自动起跑。Run progress 与消费仍同事务，接受成功而 Delivery 完成补记失败不阻止消费。

范围为 composition 的模型边界消费、Session/Runtime 公开注释和必要验证，无新写口、存储、队列、工具权限或调度器。Session 接受及原子消费是不可配置的硬语义，App 仍决定接收资格与显式启动，用户交互由 App 拥有；没有新增配置或槽。沿原取消、归档与持久失败边界，验证无附件通知在活跃 Run、后续显式 Run、接受/消费故障和重启下只入模一次。执行 `pnpm build`、类型检查、定向 session-inject / subagent-user-input / writeback 回归和公开 API 检查，并经独立评审与官方合入采用。

本机定向证据：新增 6 项通过，覆盖普通通知的运行中消费、临时 Session、Delivery 完成失败、取消、Run/Session 联合提交失败，以及真实 Node HTTP + 两小时后新进程读取/显式续跑；原 session-inject、subagent-user-input 与 writeback 48 项回归通过。构建、完整类型检查、公开 API 快照、quality-ratchet 和文档链接通过；这些是局部工程证据，Molis Work 双入口产品验收仍在消费仓完成。
