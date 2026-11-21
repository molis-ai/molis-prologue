# 受信 App 向指定子任务发话

2026-11-20：工程通过。Molis Work 第 59 批经用户授权的最小上游窗口：可信用户输入、Session 通知消费、停放子问题恢复、原策略回报、委派/协议分离、可读摘要与根授权重启接续（#128–#135）已全部合入公开 `main`，并随 `@prologue/sdk@0.1.0-rc.1` 由消费方正式采用（Molis Work #2115 / #2164）。本切片结项，腾出唯一 `active` 槽供后续窗口 A 独立短合同开工。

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

## 停放的子问题回答后可继续（2026-11-17，已合入）

Molis Work 第 59 批 SAI-06/10 的消费者核查发现，原 `answerInterrupted` 可结算停放问题并关闭旧 Run，但只在 `recoverRun` 刷新子代理投影，同进程继续仍被旧 `reconcile-required` 拦住。本片在已授权的最小上游窗口内补齐原恢复链：回答或恢复补交付后，按原 Session/Run 终态刷新原 subagent registry，随后 App 可在当前授权下显式继续同一子任务。答案接受与执行启动分开；任何恢复读取都不自动启动子或父 Run。

唯一事实来源仍是 Pending settlement、原 Session 历史与原 subagent 关系；不加恢复队列、消息账或持久字段。只刷新已有确证终态，活跃或无法读取的执行不能被降级；异步读取迟到不能覆盖新尝试。答案已保存但交付或投影刷新失败时，下次原恢复检查可补齐；不再次接受答案。现有精确 pending/revision、停放状态、授权、并发排他与未知副作用拒绝保持。

允许路径为 composition 恢复装配、现有子代理恢复投影、对应模块说明和定向测试；Runtime 无新增 App 入口；原公开低层 SubagentRegistry 增加受精确执行保护的终态补回报方法，没有新配置、槽或用户交互。硬语义由 SDK 保证，Host/协议依原槽可替换，App 决定可信回答及显式继续，用户从原问题表单回答。验证正常停放跨 Runtime 重开、回答后同进程继续、交付失败后的 inspect 补做、重复回答拒绝、活跃执行与迟到投影隔离；检查实际子上下文只含一次答案且父无新 Run。构建、类型检查、相关 parked/subagent 回归、API/ratchet/文档检查后独立评审、合入并采用官方包。

真实 Node 用例进一步确认旧停车判定明确排除了所有子代理，所以本次允许持久子 Run 在唯一等待为原文本/问卷、无活跃子任务/后台命令/未知副作用且可封口时沿相同规则停放。保留原父子关系与任务代次；仅因自身是子代理不再取消合法问题，父 Run 仍不自动恢复。原 Run seal 隔离旧执行者，重开由原问题主人核验并回答。

原 `subagents.continue` 同时透传已有 `startAgentRun.queued` 明确选择，调用前冻结数组；默认仍沿 Session 策略，不自动消费。回答恢复的 App 显式带原答案排队项，沿原输入准入与同笔消费，普通历史不替代答案。这个参数是现有接续入口的最小补口，不另开启动或排队服务。

父仍在前台等待子结果时关机，已封口的合法子问题保留；父的原取消意图结束自己的等待，不等待已停放子任务产生终态，也不把子结果伪造为 cancelled。等待监听在结束后释放，当前取消及普通结果仍沿原归属。活跃后代判定复用原 registry 血缘遍历，已结束直接孩子后面的活跃孙代也阻止祖先停放。

前台等待同时观察原父取消和原 Run 已封口的进程内通知，只有两者均成立才结束父等待。封口与停放分别表达：停放成功仍只由 byRun 表示；封口后停放写失败时没有假停放记录，父取消仍可脱离不会再产生终态的旧执行者。普通取消继续等子结果，不能抢先遮住未知副作用。原结果或等待结束后移除两个监听。

本次定向工程证据：7 个测试文件 56 项通过，含 6 个真实 Node/HTTP 场景（正常恢复、答案交付失败、投影读取失败、恢复锁内开跑拒绝、父前台等待时关机、停放记录写失败），以及迟到 replay、新尝试、已有回报/权限保留和活跃孙代拒绝。构建、完整类型检查、公开 API 快照、quality-ratchet 与文档链接检查通过；独立只读评审无剩余 Blocker/P1。模型响应为本机协议服务，未声称真实 Provider 或 Molis 产品验收通过。


## 接续原策略回报（2026-11-17，已合入）

Molis Work 第 59 批同步统一审批 owner 后，需要把一次业务子任务接续的审批来源绑定到该次 Run 的真实策略快照。公开 `continue` 当前只回 `run/control`；`loadPolicySnapshot(id)` 已公开，但 App 无从获得原 id。最小合同是同一返回值增加 `policy: PolicySnapshot`，直接传回原 `startAgentRun` 已冻结并保存的 `started.policy`。这是已授权父子归属及回报窗口的只读补口，不增加授权、重算策略、采用父快照或修改目录权限；目录恢复申请仍由消费方另行裁定。

调用链、写主人和模块边界不变：composition 的 continuation 只转交原结果，策略仍由原 start/EffectPolicy 保存，App 从公开返回及 `loadPolicySnapshot` 核对。没有新配置、槽、阈值或终端交互；原拒绝、取消、去重及父子权限求交不变。允许路径仅 runtime/continuation 返回合同、公开 API 快照、composition/orchestration 文档和定向测试。

验收 SAI-06/08：连续两个 child 尝试各回该次冻结结果；相同规则与 posture 共用指纹引用，冻结时间仍属于该次 Run，公开读取规则与 posture 一致；真实 Node Host 的停放恢复后接续也回该次策略。验证 build、typecheck、continuation safety 与 parked-answer live、API/ratchet/docs/clean consumer；Molis 只在上游审查合入后采用官方包。

本次工程验证：build、typecheck、API、ratchet、现行文档链接与干净安装包消费者通过；continuation safety 5/5、真实 Node Host + 本地脚本 HTTP 的 parked-answer 6/6 通过。相同策略内容允许共用引用，测试以该次冻结时间、原规则及 posture 校验归属；不把 load 的首份时间当作新 Run 时间。真实外部 Provider 与 Molis 最终产品验收尚未运行。本次上游等待精确提交评审与合入。

## 子开场的委派与执行协议分开（2026-11-17，已合入）

Molis Work 第 59 批真实界面审阅发现，SDK 将任务板操作协议拼进唯一 user 开场，消费方无法证明哪一段是父代理委派原文。沿已授权的可信输入/父子回报窗口，本片保留逐字 instruction 为唯一 user，SDK 固定板操作说明独立 system；删除来自模型的重复标题，board/node 以编码引用数据表达。Context 装配尊重现有 system 角色，以 developer 必需项入包，其他消息语义不扩改。Run 开场与出网同取 prompt-submit 后消息；hook 改写不能造成记录和模型所见不一致。显式 Session 续聊不将旧 system 协议恢复为当前步骤。

唯一事实来源仍为原 Run opening、原子关系与任务板，不加消息账、权限或公开来源字段。来源归属是不可配置的硬语义；现有 Context/Host/协议槽可替换，模型和工具仍由 App 选择，用户展示归消费 App。允许路径为 composition 的 dispatch/context、模块合同、此短合同与定向测试；不处理消费方另行待决的重启目录重新授权。

SAI-03/04/07：验证真实 Node/HTTP 出网与开场角色一致，委派原文精确保留，模型标题不提升为 system，hook 改写两处一致，续聊不带旧板协议；原取消/拒绝/回报不变。构建、类型、相关子代理/context 回归、API/ratchet/docs/干净包消费者后独立评审合入，消费方再采用正式包。

本片工程证据：build、完整 typecheck、公开 API、quality-ratchet、现行文档链接与干净离线消费者通过；五个定向文件 25/25 通过，含真实 Node/HTTP 与新进程读取。独立只读合同及实现评审无剩余 Blocker/P1。模型响应为本机 HTTP 协议服务，Molis 真实 Provider、最终产品展示及用户验收分别在消费仓完成；没有以此关闭目录重授权待决项。

## 原父回报的可读摘要（2026-11-17，已合入）

Molis Work 第 59 批 D 轨实物复核发现，父对话直接显示原 peer 协议里的内部执行引用。沿已授权的父子归属与回报窗口，保留模型正文及原 Delivery/Session 消费链，在原 Envelope 的附件中固定该次结果的摘要，供 App 按结构化来源展示。不新增消息账、查询服务、自动续跑或目录重授权。

`EnvelopeAttachment.summary` 为可选有界显示文本，同一信封附件摘要合计不超过该受众原 body 上限，沿原密钥/路径脱敏；附件经原 owner 快照、持久化，参与同键同内容核对。新增子代理附件约定：`subagent-child` 的 id/version 指原 child，`subagent-result` 的 id/version 指结果所属 Run、summary 为该次原 report.summary；`subagent-input` 的 id/version 指本人补充所属 Run，仅表示有原输入通知。原 parent-run/message 附件、body、幂等键与投递状态不变。消费 App 仍须核信封 from/to、原父与精确 child/attempt；普通 peer 不能冒认子结果，旧缺元数据只显示通用通知，不按文本或当前 registry 的最新 report 猜补。

Session 的下一 Run 开场与运行中消费均保存原 Envelope 引用。开场 ledger 的 peer 正文为原已接受 text，模型仍收到既有 injected 包装；原消费验证不放宽。公开类型与 API 快照同步，既有 Envelope 行的可选附件元数据不新增存储版本或迁移分支；旧行无 summary 合法，但没有可读摘要的证明。硬边界为原尝试归属、摘要上限与脱敏、同键拒绝及 Session 消费；没有新增可配置槽，用户展示由 App 决定。

允许改动 delivery 附件合同、composition 子回报、session 开场及其对应测试/模块文档/公开快照。验证：同 child 两次不同摘要在重启后分别保持；live 与下一 Run 开场保留原引用且模型 body 不变；同键换摘要/来源拒绝；附件输入和返回对象修改不污染原事实；超长/敏感摘要拒绝；旧/普通 peer 不冒认。Molis 消费端另验跨 Session/兄弟错配拒绝及实际双入口显示。

评审修正：原等待接续与即时回报复用同一附件构造，沿原键只投一封。摘要准入先于回执状态改变；拒绝时内存与持久事实不变。恢复冻结已接受的摘要，不按重启后收紧的发送额度裁剪或拒读；新发件仍守当前额度。验证覆盖两种发送先后与重开重放。

## 根授权重启接续（2026-11-17）

真实 Node 重启后，原子问题的答案能通过原 pending owner 入队，但显式继续报 `ROOT_NOT_FOUND`。现有根是进程内授权，退出即失效。消费 App 在确认当前许可与原目录一致后，可在 `Runtime.subagents.continue` 提交 `renewedRoot` 和原父子/Run。授权与路径仍由原 Host/App 负责，SDK 的准入核精确旧根、当前新 grant 和沙箱上限，沿当前子任务的占用与启动屏障。已有 `StoredSubagent` 的最新 Run/根成对更新，原工作区放置引用、旧 Run、原队列和父归属仍各由自己的原账管理。

验收 SAI-06/08/10：真实 Node 重开使旧根失效，原问题回答后用同路径新根在原 Session 继续一次，结果投给原父。分别拒绝旧根代签、新根未登记、原父/Run 不符、仍在运行、待对账或超原上限。拒绝不消费队列、不发送模型请求。续跑使用新策略与文件观察，旧 Run 的授权和观察不能替新 Run 通过。Molis 自己证明项目、角色、安装和路径的一致性，SDK 不接收路径字串或让模型选择重授权根。

接入官方 #134 时发现，`history: "session"` 仍要求另外写一条用户消息。可信子任务接续在 `expected` 与 `queued` 精确选择原输入 ID 的条件下，可直接消费那份新输入。空队列、已撤回或错会话的 ID 不启动。普通 Session 开跑的校验保持原样。

App 可提供同步 `assertBeforeAccept`。持久 Session 要求 Host 实现 `storage.commitGuarded`，Node Host 已提供。Host 完成异步准备后同步检查，再提交 Run 准备记录和精确队列消费。检查拒绝时保留原队列，已生成的准备记录沿既有清理路径移除。验收用真实 Node 存储验证无附加 caller 的接续，并分别在有原答案和无携带输入的提交准备中撤权。
