# 子任务独立授权目录与执行前观察

状态：2026-09-13 SDK 前置已实现、集成并验收。消费 App 队列当前「多 writer 在隔离 worktree 中工作并整合」的必要前置；不推进 Prologue 新场景，不将本前置通过写成 消费 App 内部完整。

## 目标、证据与主人

实施前 composition/core/surfaces.ts 的 subagentDispatcher 总把父 rootRef 传给孩子；系统 dispatch-subagent 无目录选择。App 的 runtime.subagents 只能 list/get/cancel，拿不到在首个子 Effect 之前接入现有 Review 的实际 Run 控制。因此隔离目录不能靠消费 App 拼任务提示来实现。

沿用 docs/product/requirements/engines/orchestration/subagent.md、orchestration/README.md、composition/README.md 与 workspace/README.md。Host/Workspace 拥有已授权根；orchestration 拥有派出、根选择和父子关系；Session/Run/Effect 原账不变；App 决定预先分配哪些根并在真实 Run 上观察和处理审批。SDK 不懂 Git、Project、writer 名称或整合业务。

## 冻结公开行为

1. `Runtime.startAgentRun` 增加可选、类型化的 `subagents` 装配输入：`workspaces` 为 `{id, rootRef}` 数组，`requireWorkspace` 为布尔，`onStarted` 为受信任应用观察回调。id 为有界非路径稳定标识；rootRef 只能是本 Runtime workspace 中现存、Host 已授权的精确根。开始时深拷贝冻结；重复 id、重复根、未知根当场拒绝，零子执行。requireWorkspace 为 true 时不能把父根作为子根，不给目录的派出失败；未配置选项沿用旧同根只读用法。
2. `dispatch-subagent`/`SubagentRequest` 增加可选 `workspace` 标识。模型只选冻结集合中的 id，不收 rootRef、路径或授权数据。请求不存在/未授权标识须在 fork/子 Provider/工具前失败。该集合是父 Run 显式获授的子目录上限，不能由子任务请求扩展。子 Run 的 sandbox、网络、工具仍不宽于父冻结值，再和选中根、Character 与 Host 求交。父根只读并不授予子写权；只有父 sandbox 与工具均允许且预分配根本身可写时才可写。子目录集合不隐式传给孙子。
3. 绑定参与现有 Agent 开始解析的不可变事实/幂等比较；相同开始键换目录集合/required 不能悄悄复用原权限。沿用已有协议指纹，不新增平行 manifest/hash 机制。同一父 Session/Run+子键的重试返回同一孩子/同一绑定；换 workspace 的同键请求明确冲突。实际子 root 在开始后不受调用方对象、注册表或后续父 Run 修改影响。
4. 同一个已分配根不能被本 Runtime 两个活跃的会写的子运行同时占用（包括不同父 Run）；派出时冻住 `sandbox: "read-only"` 的孩子可以和别的只读孩子共享（113-7 `OM-O03`，这把锁只管 SDK 工作区里的写）。占用依托已有子登记的真实 root 身份，不能靠展示 id 或幂等键前缀。两个名字别名同一个根也不能绕过。已终态释放；失败/取消/重复派出不泄漏占位；先预占再 await，覆盖真实并发交错。不引入租约、分布式锁或跨进程调度；Host 与消费方仍须确保不同授权引用没有映射为同一共享可写目录。
5. `onStarted` 接收精确父 Session/Run、真实 child Session、选中 workspace id/rootRef，以及与 startAgentRun 返回相同的实际 run/control/pack/evidence/policy 对象。回调只用于接上现有观察/审批，不是工具执行器、重写子配置或另一调度器。它必须在该孩子首个 Provider/工具前完成，ephemeral 与持久 Session 均成立；持久关系仍先落盘。同键重试不再调用。回调失败或父取消，收尾同一个子 Run，零子 Provider/工具，名额与根占位不泄漏，不留下永远 running 的对象。保留原来的关系提交失败和取消屏障。
6. SubagentHandle 增加可选的 workspace `{id, rootRef}` 供受信 App 精确回收来源；持久关系同一存储保存该引用（允许旧行缺此字段）。模型工具结果/普通事件仅包含安全 workspace id，不能把根能力/绝对路径/内部正文灌给模型。恢复仍依据真实子 Run 终态；子树里有未知副作用（或效果账读不全）为 reconcile-required，没有可靠终态也没有未知写的收成 failed（`RUN_INTERRUPTED`，113-7 `OM-O02`），绝不重建授权或调用 onStarted/Provider/工具。只存引用，不复制子运行全状态。
7. 缺省行为、只读子角色、Character、深度、并发、幂等、等待和取消全部保留。不添加 App steer、自动续跑、Git/文件操作或新槽。onStarted 不给审批默认 allow；写入仍由原 Effect/Pending/Host 链处理。

## 四层、文件和执行边界

硬边界是冻结授权集合、权限求交、唯一真实执行/关系与执行前屏障。可换实现仍是已有 collaboration/Host；不增加槽或根创建 callback。App 提供已授权根与观察器，人数/深度沿用 config.orchestration.subagent；用户选择目录、任务和审批在消费 App。

唯一 Grok CLI writer，grok-4.6 / xhigh，fresh 隔离当前完整副本；主会话维护需求/合同/队列、独立验收与集成。禁止改正式仓库、其他文件、依赖、Host/Rust、Git、网络/MCP、spawn agents、ForkLight。允许修改：
- packages/sdk/src/orchestration/core/subagent.ts、subagent-persistence.ts、core/index.ts、api/index.ts：请求、绑定、真实占用和持久身份。
- packages/sdk/src/composition/core/runtime.ts、surfaces.ts、subagent-recovery.ts、system-tools.ts、core/index.ts、api/index.ts；可新增 composition/core/subagent-workspaces.ts 承担完整冻结/选择职责。Runtime 只加必要接线，勿大范围拆类。
- packages/sdk/src/agent/core/start-input.ts：仅现有冻结开始事实中的子目录权限集合与幂等语义，不给模型输入开裸根入口。
- packages/sdk/src/tool/core/system.ts、model/core/types.ts、kernel/core/error.ts、src/index.ts：必要闭集参数、安全事件和公开导出。
- packages/sdk/test/subagent*.test.ts；可新增 test/fixtures/subagent-workspace-child.mjs 真实跨进程测试。

遇到接口冲突、需要其他模块/Host 改动先报告具体事实，不用第二条执行链补齐。保留所有既有改动，不能为绿色改旧测试语义。

## 验收与验证

公开 SDK 真实父子调用：父+两个已授权子根，各自读取同名文件并经批准写入，输入/输出/磁盘状态一致，父根不变；Host 不允许时零写。验证未绑定/伪造/重复根拒绝和同键绑定冲突、原对象修改不换目录、父 read-only sandbox 不扩权。用明确屏障制造同时派出两个会写的请求竞争同根，只有一个实际子 Run，另一失败（两个只读的同根共享）；不同根真并发且各自可取消。

应用回调在首个子 Provider/工具前观察，并能看到/批准真实写 Effect；持久与 ephemeral、回调失败、父取消、持久提交失败皆无漏执行/永远 running/并发名额泄漏。真实 Node Host 两个进程恢复 workspace 来源和结果，计数证明零模型/工具/回调重放。既有 subagent 回归、角色和结构测试通过；主会话用独立 expected 验证并对关键根选择/屏障故意改错确认测试敏感。

命令：`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`、`./node_modules/.bin/vitest run packages/sdk/test/subagent*.test.ts`。真实 Provider 验收在 消费 App 父合同；当前 SDK 全量 typecheck 的 14 条既有测试诊断与四项既有回归失败须和基线区分，不能宣称全绿。


## 首轮独立验收后的修正（2026-09-13）

公开 SDK 的真实 Node Host 验收已通过独立目录/并发、同根争用、子 Review 分别批准拒绝、父只读限制、取消、调用方输入对象修改和双进程恢复。另实际复现两处未满足原冻结合同的缺口：

- 父开始时把 alpha 登记为 read-only，开始后经公开 workspace.adopt 把同一根登记为 workspace-write，孩子能够实际写入。这违反开跑时冻结的目录权限上限。冻结目录时须同时保存其当时档位；派出/实际子执行采用父冻结档位、该目录原档位、当前 Host/根档位的更窄值。后来授权变宽不能扩大旧 Run，后来收紧仍须生效。该档位进入原开始事实的幂等比较；不引入第二套权限状态机。
- 输入已有 root id 但伪造 revision 时被接受。精确引用须同时匹配 kind/id/revision，不能偷偷拿当前根替代错误版本。

两项均限原允许路径。已有新测试文件另有一处 async 语法错误需要修正后实际执行。测试环境 node_modules 已改为本地可写缓存目录加只读依赖符号链接；不得放宽沙箱或改安装依赖。主会话将重新运行独立验收，不以 writer 自测代替。


## 前置验收结果（2026-09-13）

18 个合同内源码/测试文件已从隔离候选集成，复制前核对正式文件与原基线一致，无范围外改动。正式 SDK 生产构建通过。子任务回归 7 个文件 77 项全部通过；主会话独立的 20 项真实 Node Host 验收通过，包括目录/权限冻结、并发根争用、完整写审批与真实磁盘、观察失败/取消零执行和两个真实进程的终态/中断恢复零重放。

独立故障注入在可丢弃的构建副本中进行：把子根误改为父根时，验收读到 PARENT ORIGINAL 而非 ALPHA ORIGINAL 并失败；跳过执行前观察时，验收发现实际子 Provider 被调用一次而非零次并失败。生产候选不含这些注入。

首轮发现的根档位未冻结、错误 revision 被接受已修复并通过真实行为回归。新增测试曾因未回答父 dispatch 审批而超时；仅修正夹具的策略范围，写入仍经真实 Pending，原 readonly 零写断言保留。没有为绿色改生产语义。

通过的是 SDK 消费前置，Git/Tauri/Writers UI 与整合仍在 消费 App 父合同继续。本次未重跑 SDK 全量检查；先前记录的全量 typecheck 14 条既有测试诊断与 4 项既有回归失败不在本项修复范围，也未据此宣称全量绿色。
