# Prologue 前置：可审查、可取消、可重复验证的前台命令

## 消费者、依据与目标

消费者是 Flyleaf [当前 Flyleaf Work Item](/Users/yijunwang/code/flyleaf/specs/flyleaf-v01/work-items/run-controls/spec.md) 的 Coding Agent 修改—验证循环。依据 Prologue 工作区 command、Agent control、副作用 chain 和 Host 分册；本项为已宣称完成能力的真实消费回归，不推进后台命令、PTY 或新的场景。

运行规则由 Prologue 的 docs/slices/requirement-order.md 和本补充合同承载。主会话维护文档、独立验收；Grok CLI / grok-4.6 / xhigh 是唯一生产 writer。

## 已复现事实

主会话独立脚本位于 /private/tmp/flyleaf-run-controls-preflight，使用 SDK 公开入口；Provider 为本地脚本帧，未向外部模型发送代码或用户资料。

1. public-path.mjs 的真实 awaiting-approval：Effect proposal 仅有 executable/argv 的 subject、拼接摘要与 fingerprint，没有 cwd、环境变量名单、超时、root 或 reviewRef。消费方无法审查实际执行计划。
2. commands.mjs 的真实 SDK + Node Host + 磁盘：同 Session 两次 Run 都请求 node repeat.mjs，第一轮实际执行并写 ran，第二轮工具返回 EFFECT_ALREADY_DISPATCHED，磁盘只有一次。fingerprint 缺根/Run/实际调用身份。编码任务在同 Run 修正后再次执行同命令也必须作为新一次操作，不能共用前次批准。
3. 同脚本的取消场景：真实子进程启动后 await run.cancel()，Host cancelCommand 调用数为 0，after-cancel.txt 实际写入；终态却是 cancelled。源头是取消等待工作结束、前台命令未接取消信号，仅终态回调收后台进程。
4. native/src/main.rs 直接调用真实 Rust Mutation.run_command，node 输出 512 KiB stdout + 128 KiB stderr：1 秒后超时，exit_code=None，两个管道仅各读到 65,536 字节且 truncated=false。实现先等退出再读管道，子进程先被满管道堵住。它应正常退出并报告有界截断。

另一个已复现的 pause→cancelled 问题由后续控制切片处理，本 worker 不修改暂停/压缩/检查点算法。

## 冻结行为和模块 Contract

工作区拥有实际 CommandPlan、命令审查内容、执行结果和取消句柄；Effect 继续只拥有通用审查引用/审批与派出状态；Tool/Agent 传递可信调用身份和取消意图；Host 运行与杀进程树；observability 只投影真实回执。模块间用现有公开窄口的明确扩展，不引入跨模块内部访问、通用查询总线或另一条执行循环。

### 审查与身份

沿用已发布的 EffectProposal.reviewRef 和资源读口，新增公开 CommandReview v1（kind 为 workspace-command）。载荷来自同一实际不可变 CommandPlan，至少包括 rootRef、executable、分项 argv、根内 cwd、envAllowlist 名称、timeoutMs、escalate 及可关联实际操作的身份。环境值、绝对根和凭据不进入预览。资源必须在 awaiting 通知前完整可读；不能由 App 重新 prepare、重读参数或解析拼接摘要来重建审批内容。

fingerprint 必须区分实际授权根与真实 Run，且 Agent 在同 Run 的每次明确新工具调用具有可信的调用身份。新调用重新审批，绝不复用旧批准；同一计划重派仍受原先最多一次约束。可信身份由执行侧生成/传递，不把模型提供的 tool call id 当全局唯一，不靠 Flyleaf 加随机 argv 绕过旧判断。prepareCommand 可以增加窄的 operationKey，系统执行器按当前 Run 内调用次序给出；直接 App 不提供时保留同计划幂等并至少绑定 root/Run。取消 commandId 与“批准的是哪次操作”分别表达，取消凭据不作为内容指纹的随机盐。

### 取消与输出

Run.cancel、control.stop(cancelled/stopped)、输入撤权沿同一取消语义触达进行中的前台命令。取消在发出请求时通知实际执行者，不能等命令完成再杀；等待审批期间取消零派出；派出临界区取消不能漏掉刚启动的进程。Host 清理整棵进程树并等待结果，才可说本命令已取消；已发生外部作用不回滚也不宣称零副作用。相邻 Run/根的进程不受影响，重复取消无重复动作，终态不能被迟到结果改成成功。取消/失联无法确认时进入可解释的未知状态，不伪造收尾。

允许给 Run 执行上下文/控制面增加取消通知窄口，连接 ToolRunner/WorkspaceMutator；不通过轮询补一套 Run 状态机。工具执行超时同样必须停止其真实命令，不允许 deadline.race 返回后进程继续运行；人工审批仍不占命令执行超时。

Host CommandReceipt 增加明确 cancelled 布尔事实，Node/Tauri 实际取消均填准确值；正常结束、非零退出、超时、启动失败不能冒充取消或 exit 0。现有 Host 实现和构造回执的测试只做所需同步。Rust 同时读取 stdout/stderr，收集时施加每路既有 64 KiB 上限，继续排空超限数据，可靠标记截断；不得先无限收集再截断。原生命令执行不能阻塞取消 IPC 和窗口响应，必要时使用 Tauri 的既有后台阻塞任务机制。

Workspace runCommand 公开结果保持现有退出/输出字段，并增加实际 commandId 与 Effect 关联；Evidence 检查投影保留这一关联和 Host 的 stdout/stderr、truncated、timedOut、cancelled，供 App 在运行中及终态读取。只能记录真正收到的回执，不由模型文字生成，不能把两个相同命令合并。大输出继续有界，不进入通用审批摘要。持久化恢复沿 SDK 的既有事实主人，在恢复切片另行核对；本项不新增命令日志数据库。

### 四层

硬边界为完整操作绑定、唯一副作用门、只读/计划零命令、最多一次派出、未知不自动重放、真实取消与输出上限。Host 是可替换实现；App 配置工具/模式/策略，不能绕过边界；用户在消费 App 中批准、拒绝和取消。命令结果只陈述执行事实，不判断“测试已通过”。

## 生产允许范围

SDK：workspace/core/mutate.ts 与同职责命令文件和公开导出；host/core 的 CommandReceipt 合同、host/plugin/node-mutation.ts、host/plugin/tauri.ts 及 memory Host 回执构造；tool/core/invoke.ts 的取消/调用身份传递；session/core/run.ts 与其公开执行上下文；agent/core/control.ts 的取消通知（不改 pause/steer）；composition/core/runtime.ts、system-tools.ts 的装配；observability/core/evidence.ts 真实结果投影；以上直接相关 public exports 和行为测试。

Rust：crates/prologue-host-tauri/src/mutation.rs、lib.rs 的前台命令/取消接线；必要同 crate 公开 CommandReceipt 构造；tests/mutation.rs、plugin.rs 及定向命令行为测试。若需要新增文件，只按命令执行/输出收集这一完整职责拆分，不建 Helper 层。无新 crate/npm 包/依赖，不重构租约、网络、凭据、补丁、检查点、后台/交互命令。默认配置和权限只在准确取消/命令实现必须时同步，不开放整个权限组。

共享文档只由主会话修改，writer 不改 AGENTS、队列、需求、合同、锁文件或发布物，不运行 Git，不接触凭据、环境文件或用户项目。具体 CLI allowlist 比本节更窄。

## 独立验收

- 公开 Agent 真实 ask 提案可完整读取，与最终 Host 收到的 executable/argv/cwd/env 名称/超时/root 逐项对照；参数含空格的 argv 不拼接误解；未批准、拒绝、取消、只读时派出零次。旧/不同操作批准不能放行新的命令。
- 真实 Node 同 Run 相同命令两次调用、同 Session 新 Run 和两个授权根分别执行，实际磁盘计数与审批次数一致；同一计划重派仍不能重复执行。expected 独立于实现生成。
- 真实 Node 与 Rust 子进程及孙进程取消/超时后不再产生延迟磁盘写入；取消批准前、执行中、已完成后语义准确；不影响另一 Run。Run/工具超时路径均验证，不能只调底层 cancelCommand 自证。
- 真实成功/非零退出 stdout/stderr、64 KiB 以上输出、启动失败、取消、超时均得到准确状态。双管道大量输出不能卡到超时；计数/截断与最终回执一致。
- 相关公开调用测试、SDK build、定向回归和 Rust command 测试通过；最后由 Flyleaf 真 Tauri + 真实 Provider 验收完整路径。没有真实桌面证据不宣称整个消费项完成。

命令：./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json；仓库现有 Vitest 定向命令（--configLoader native）；cargo test --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri --test mutation 与相关 IPC 测试。原仓已有的全量类型检查基线诊断单列，不夹带修复。

## 独立回归基线

主会话另写 accept-commands.mjs，通过公开 SDK + 真实 Node 子进程验证实际用户行为。当前原实现中，同 Run 第二次相同命令未再审批，拒绝后的新 Run 也没有新审批；run.cancel 等到子进程自然结束，control.stop 在限定等待期内也未收尾。四项均失败，和上面的根因一致。测试失败不作为实现完成证据，修正后必须在同一脚本复验。


## 前置实现与独立验收（2026-09-10）

27 个 Prologue 源码/测试文件已从隔离候选集成，原文件逐项比较无并发冲突。原 SDK build 通过；未 commit/push。实际公开形状为 CommandReview v1、WorkspaceCommandReceipt、CheckEvidence、RunDriver.onCancelRequest、ToolAbort（工具超时通知）和 WorkspaceMutator.abortForeground。

- 独立公开 SDK + 真实 Node：完整批准参数与最终 Host 请求逐项一致；同 Run 及新 Run 重复检查独立审批/派出；拒绝和待审取消零子进程；Run.cancel/control.stop 杀父子进程；有效 UTF-8 和非法字节解码均受 64 KiB 限制；真实默认工具超时结束时已有可读回执。脚本 accept-commands.mjs 共八项分别通过。
- 独立 Native 程序五项通过：中文输出、逐项参数/非零退出、非法字节解码上限、父进程退出后超时、父进程退出后取消。两项取消/超时均检查迟到文件未产生。
- Cargo mutation 16 项通过；Tauri 插件 IPC 7 项通过。IPC 首次在沙箱内因无法创建随机测试 app 的租约目录失败，经仅用于隔离测试数据的权限提升后通过；未改变生产语义。
- Grok 的 SDK 定向测试涵盖命令、取消、证据、补丁审查、工具期限、后台命令和角色控制，最终相关批次通过。最初隔离快照缺 tsconfig.base.json，主会话补入未修改的原配置后 SDK build 通过，这不是生产代码类型错误。

SDK 与真实 Host 前置达到功能可用。Flyleaf 的真实模型、审查窗口和输出体验尚未运行，最终消费完成门仍在 command-interface.md，不能用本页代替桌面验收。暂停、压缩与恢复不在这次生产改动内。

## Tool-deadline reason correction (2026-09-10)

Flyleaf consumer acceptance found that the real 30-second tool deadline stopped the process but lost its cause: the Host correctly returned cancelled=true and timedOut=false. WorkspaceCommandReceipt and CheckEvidence now carry optional stopReason (cancelled or timed-out) from the existing foreground cancellation seam. Raw Host flags are preserved; the first accepted stop intent wins, natural completion is not relabelled, and pre-dispatch expiry starts no process. The system-tool observation also states the real reason.

The 3 source and 4 test files were reviewed and integrated after unchanged original preimages were checked. SDK production build and 31 focused tests passed. Independent public SDK + real Node default-deadline acceptance returned stopReason=timed-out with the raw cancelled=true flag. Flyleaf mapping and real desktop acceptance remain in the current consumer slice; this does not complete the parent controls/compaction/recovery item.
