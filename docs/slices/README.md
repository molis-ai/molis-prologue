# 切片

这里存放现役开发切片。一次只能有一份文件标记为 `active`。

每份切片保持短小，至少写清：

1. 用户完成后能做什么。
2. 当前问题与证据。
3. 完整调用链和唯一 owner。
4. 包含、不包含与允许修改路径。
5. 正常、失败、取消和必要恢复行为。
6. 验证命令和完成标准。

## 完成证据的下限

每一刀必须有一个**真实可运行的消费者入口**：`packages/sdk/test/*.live.test.ts` 或同等脚本，只走 `@prologue/sdk` 公开入口，跑在真实 Host 上（真实网络、真实磁盘、真实进程）。

内存假 Host 只能证明状态机和拒绝路径，**不算完成证据**。缺 Key 或缺环境时真实证据没跑，切片里必须写「未跑」，不得用跳过或 Mock 顶替。

## 现状
- [`platform-upgrade.md`](./platform-upgrade.md) 为本轮唯一 `active` 切片，顺序和结论见[需求执行顺序](./requirement-order.md)。
- [`wave1-review-handoff.md`](./wave1-review-handoff.md)：handoff（2026-12-08，PR `#242` Wave 1 全仓红队加固合入 `main` `8993ecd15` 后的完整交接：包含 Phase 0 独立冷启动复查轮 `R1–R8`、Window B / Window C / Later 与 `not-done.md` 漏接债务路线及 3 个跨仓待决项；非 `active`）。
- [`taskboard-refactor.md`](./taskboard-refactor.md)：已合入（T6 见 #229，2026-12-01 方案为任务板重构 T1–T6：合成一种板、主流程窄口、绑定分级、跨板、每格单独存、起步加速；每刀一个 PR，T1 换包要改的见 [taskboard-one-board](./slimming-batch-113-work-swap/taskboard-one-board.md)）。
- [`slimming-batch-113-work-swap.md`](./slimming-batch-113-work-swap.md)：进行中（2026-11-29，[113-7](./slimming-batch-113.md) 换包清单：消费 App 在唯一一次换包时要跟着改的导出、错误码、必填参数与行为变化，随各 PR 合入逐条补齐）。
- [`subagent-user-input.md`](./subagent-user-input.md)：工程通过（2026-11-20 结项；#128–#135 已全部合入公开 `main` 并随 `@prologue/sdk@0.1.0-rc.1` 由 Molis Work 第 59 批 #2115 / #2164 正式采用）。
- [`harness-optimization-plan.md`](./harness-optimization-plan.md)：in-progress（2026-11-20 终校，对应消费 App Molis Work 决定 57／决定 58 的三窗口 Harness 优化规划：窗口 A P0 止血包[含 4 大红队 P0 暗伤、3 处 `kernel/redact` 密钥脱敏、`run.ts` 全序持久屏障、KV-Cache、`edit`、新熔断器与 Tauri 3 处 Bug] / 窗口 B 协议栈、`Two-Zone system`、静态工具面与 `invokeAll` 透传修复、`code-mode`、`read-resource`/`grep-resource`、持久压缩与 Clean Handoff、Memory LRU/Scope、Skill/编排/4 零触发 Hook/5 付费门与观测 / 窗口 C macOS Seatbelt + Linux Bubblewrap 双平台 OS 沙箱与本地出站代理；非 active，尚未开工写码）。
- [`attachment-order.md`](./attachment-order.md)：工程通过（2026-10-20，两个请求体适配器把图逐张插到最前，几张图整组倒序送给模型；改成按给定顺序一次插到正文前面，11、21、50 张两种协议与真实 Node Host 上实测；不进队列）。
- [`attachment-placeholder-prefix.md`](./attachment-placeholder-prefix.md)：工程通过（2026-10-20，附件占位串加 `-END` 结尾，互不为开头；一次调用带 11 张以上原图不再被「恰好一处」误判整次拒发，11、21、50 张在真实 Node Host 上实测；不进队列）。
- [`call-attribution.md`](./call-attribution.md)：工程通过（2026-10-19，BL-162；#54 已合并，评审记下的 K1 至 K5 已补：编号有长度上限、`runningStepOf` 只认「板不在」、内联镜像有类型断言；每一笔副作用的归属上多三项可选的关联：哪次工具调用、哪次模型调用（`usage-recorded.callId`）、绑定节点在跑时任务图上的那一步；只作关联、不作授权，不进指纹；跟着等待与效果落盘，收和读同一个判据；不进队列，挂在「等人」下）。
- [`host-command-path.md`](./host-command-path.md)：工程通过（2026-10-18，两台 Host 起命令时 `PATH` 只留授权根之外的绝对项，裸名不再解析到授权根里模型改过的文件；不进队列）。
- [`command-no-exit-code.md`](./command-no-exit-code.md)：工程通过（2026-10-19，Node 前台命令起不来和别的路一样报 `COMMAND_FAILED`、不交回执；被信号结束时不再写 `exit undefined`：`run-command` 与诊断提醒写 `exit none (a signal ended it)`，写后检查写 `not checked: no exit code (a signal ended it)` 并留 stderr，说法收进 `exitOutcome`；不进队列）。
- [`coding-diagnose-command.md`](./coding-diagnose-command.md)：工程通过（2026-10-18，写后检查改成执行器交回一条命令，SDK 核过再经命令审查去跑，回执挂在写入的调用上；删 `config.workspace.diagnoseAfterWrite`；不进队列）。
- [`after-write-check-key.md`](./after-write-check-key.md)：工程通过（2026-10-18，执行器拿到写后检查的身份，和审查卡上的 `operationKey` 一字不差；导出 `isAfterWriteCheckOperationKey`、`afterWriteCheckReceiptKey` 与三种工作区资源的种类常量；不进队列）。
- [`after-write-check-marker.md`](./after-write-check-marker.md)：工程通过（2026-10-19，写后检查按包里的 `afterWriteCheck` 标记认，不按工具名认：一台 Runtime 里几个包都带得了，名字由包定；一个包至多一样，只能是 `safe-read`；不进队列）。

- [`s1-openai-compatible.md`](./s1-openai-compatible.md)、[`s1-anthropic-compatible.md`](./s1-anthropic-compatible.md)、[`s2-readonly-agent.md`](./s2-readonly-agent.md)：done。这三刀是 V1 / V2 的验证记录，不是队列上某一项的完整落地。
- [`model-reasoning-effort.md`](./model-reasoning-effort.md)：done（2026-09-30，对照别家 harness 补缺第 1 项：推理力度旋钮；Provider 侧接受与否未跑）。
- [`workspace-secret-scan.md`](./workspace-secret-scan.md)：done（2026-09-30，对照别家 harness 补缺第 2 项：写前扫密钥）。
- [`session-app-entries.md`](./session-app-entries.md)：done（2026-09-30，对照别家 harness 补缺第 3 项：App 自有条目）。
- [`agent-model-switch.md`](./agent-model-switch.md)：done（2026-09-30，对照别家 harness 补缺第 4 项：中途换模型）。
- [`host-enterprise-network.md`](./host-enterprise-network.md)：done（2026-09-30，对照别家 harness 补缺第 5 项：企业网络只经 Host）。
- [`agent-streaming-tools.md`](./agent-streaming-tools.md)：done（2026-09-30，对照别家 harness 第 6 项：流式边收边跑；未声明工具的整批拒绝改成逐条核名）。
- 对照清单第 7 项「本轮点名 Skill 注入」按用户指示跳过：它的价值在斜杠交互，归 App。
- [`mcp-rule-allow.md`](./mcp-rule-allow.md)：done（2026-09-30，对照别家 harness 第 8 项：MCP 工具按规则放行；不改代码，补真实 Host 证据与分册）。
- [`sandbox-grants.md`](./sandbox-grants.md)：done（2026-09-30，对照别家 harness 第 9 项：沙箱内点名扩权；OS 级放开随真隔离一起做，两台 Host 仍报 `absent`）。
- [`subagent-writeback.md`](./subagent-writeback.md)：done（2026-09-30，对照别家 harness 第 10 项：子任务后台化与父亲让出；顺手补上「已接受的注入不进 Agent 包」的旧缺口）。
- [`subagent-yield-app-wake.md`](./subagent-yield-app-wake.md)：done（2026-10-09，让出之后的续跑可以归 App；消费 App 升级评估第 13 项）。
- [`agent-sleep.md`](./agent-sleep.md)：done（2026-09-30，对照别家 harness 第 11 项：Run 内自节奏休眠）。
- [`context-micro-compaction.md`](./context-micro-compaction.md)：done（2026-09-30，对照别家 harness 第 12 项：旧工具观察微压缩）。
- [`host-storage-exclusive-owner.md`](./host-storage-exclusive-owner.md)：done（2026-10-09，独占写主人重开时清掉死去主人的写声明；消费 App 升级评估）。
- [`resource-revoke-discard.md`](./resource-revoke-discard.md)：done（2026-10-15，撤销和回收先作废资源索引，再用 `discard` unlink 密文块；不进队列，不改 `NodeStorage.write`）。
- [`found-tools-declared.md`](./found-tools-declared.md)：done（2026-10-16，延后的工具不搜也调得动、搜过的之后照常声明；检查器说出参数形状，`board-wait` 照它写类型；不进队列）。
- [`ask-user-number-unit.md`](./ask-user-number-unit.md)：done（2026-10-16，数字题可选 `unit`，只用来显示，落盘读回都带着；不进队列）。
- [`ask-user-reference-kinds.md`](./ask-user-reference-kinds.md)：done（2026-10-17，App 列出对象引用题的种类，`refKinds` 成了 `enum`，名单外的当场失败；不进队列）。
- [`ask-user-run-reference-kinds.md`](./ask-user-run-reference-kinds.md)：done（2026-10-17，开跑时可带这一跑的对象种类名单，换掉 Runtime 那一份，子任务沿用；不进队列）。
- [`ask-user-parked-restart.md`](./ask-user-parked-restart.md)：done（2026-10-17，正常关机时只在等人回答的那一跑停放在题上，重开后 `answerInterrupted` 回答、答案交给下一跑；两次写之间崩了补做一次；不进队列）。
- [`pack-parameter-branches.md`](./pack-parameter-branches.md)：done（2026-10-16，会话给自己包里的工具参数加分支，每次组请求时现问；登记那一份永远在、调用照旧按登记核；不进队列）。
- [`find-tools-with-deferral.md`](./find-tools-with-deferral.md)：done（2026-10-16，延后了工具，`find-tools` 就带名册在场、调得动，不看名单和角色点没点它；不进队列）。
- [`micro-compaction-receipts.md`](./micro-compaction-receipts.md)：done（2026-10-09，微压缩不收改世界那一笔的回执；消费 App 升级评估第 5 项）。
- [`evidence-turn-changes.md`](./evidence-turn-changes.md)：done（2026-09-30，对照别家 harness 第 13 项：Turn 级变更摘要）。
- [`memory-auto-promotion.md`](./memory-auto-promotion.md)：done（2026-09-30，对照别家 harness 第 14 项：自动记忆提炼与伪标记中和）。
- [`workspace-copy-root.md`](./workspace-copy-root.md)：done（2026-09-30，对照别家 harness 第 15 项：隔离副本）。
- [`coding-diagnose-after-write.md`](./coding-diagnose-after-write.md)：done（2026-09-30，对照别家 harness 第 16 项：写后诊断回灌）。
- [`observability-exporter-slot.md`](./observability-exporter-slot.md)：done（2026-09-30，对照别家 harness 第 17 项：exporter 槽）。
- [`host-lease-queue.md`](./host-lease-queue.md)：done（2026-09-30，对照别家 harness 第 18 项：多窗口锁与租约排队）。
- 对照别家 harness 的 18 项到此全部处理完（第 7 项按指示跳过）。
- [`research-scenario.md`](./research-scenario.md)：done（2026-09-30，队列第 16 段：研究场景验收；没有新功能项，只加真实 Host 上的验收）。
- [`data-workbench-scenario.md`](./data-workbench-scenario.md)：done（2026-09-30，队列第 17 段最后一格：数据工作台场景验收；没有新功能项，不改 SDK 代码，附一条待用户决定的读路径边界）。
- [`headless-scenario.md`](./headless-scenario.md)：done（2026-09-30，队列第 18 段最后一格：无界面 / 后台场景验收；没有新功能项，不改 SDK 代码，用真实无窗口进程）。
- [`architecture-hygiene.md`](./architecture-hygiene.md)：done（2026-10-01，架构防腐与存量逻辑审计：阶段 0 只读审计已完成；P1–P5 与 K1、K2 / K3、Q5–Q7、Q9、Q10 已按裁决执行，F10、F8、Q8 已按你的授权执行，守卫 G1–G4 已立，`createRuntime` 4642 → 18 行、`startAgentRun` 1800 → 370 行、`driveAgentLoop` 1393 → 125 行（拆成 `LoopState` / `TurnState` / `LoopScope` 加按阶段命名的并列文件）、`createWorkspaceMutator` 742 → 24 行、`createNodeHost` / `NodeMutation` 各拆成按职责命名的类，存储记录的 `metadata` 强转 26 处换成带形状守卫的 `decodeMetadata`（Q6），全部未提交；Q8 的阶段边界各多一个微任务回合，差分结果与退路见该文 §0.4 更正 9；执行记录见该文 §0.4）。
- [`steer-receipts.md`](./steer-receipts.md)：done（2026-10-11，消费 App 输入回执第一刀：补充有身份、读到有回执；后三刀会话级持久排队、处理说明与提醒、任务板与待办引用输入各写一份合同）。
- [`input-queue.md`](./input-queue.md)：进行中（2026-10-12，输入回执第二刀：会话级持久排队；获准才带、历史可见不等于获准消费、子任务唤醒不带）。
- [`input-handling.md`](./input-handling.md)：已裁撤（2026-11-29，随 [113-7](./slimming-batch-113.md) `A-01` / `PS-14` / `OM-C07` 整体删除 `acknowledge-inputs`、`unacknowledged-input` 提醒、收工前挡与 `[input id]` 编号说明；原输入回执第三刀，只留作历史对照）。
- [`input-board-refs.md`](./input-board-refs.md)：工程通过（2026-10-13，输入回执第四刀：任务图、待办与问题引用输入；板工具的 `forInputs` / `inputs` 经引擎盖章写进 P2a 的字段，说明可指节点 / 待办 / 问题，问题带 `about` 与落定事件）。
- [`taskboard-collaboration.md`](./taskboard-collaboration.md)：合同（2026-10-12，P1 冻结稿：任务图统一协作——协作绑定节点、执行代次与尝试、等待条件组与四态观察、外部条件检查器口、唯一接续记录与启动口；实现是 P2）。
- [`result-return.md`](./result-return.md)：结果回流（2026-11-15）：一个会话一轮、接续的 `later` 答复与等会话空下来、步骤条件听问题（`asks`）、`any + settled` 先到先定、后台派出的孩子叫醒父亲那一步、重开后被截断的孩子立刻对账。

**下一项做什么看 [`requirement-order.md`](./requirement-order.md)**：从上往下第一个不是 `[x]` 的项。产品最终结果和验证里程碑见根目录 [`GOAL.md`](../../GOAL.md)。
