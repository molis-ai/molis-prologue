# hooks

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/hooks/`](../../../../docs/product/requirements/modules/hooks.md)
> 进入队列：第 14 段

## 唯一职责

在工具前后、会话起止等固定时机插逻辑的总线。

## 不拥有

不能另开一条写文件的链。命令型钩子仍来副作用链准备。

## 可配与可换

- **槽（可换执行逻辑）：** `hook-transport`——钩子往哪投：进程内、子进程、HTTP。**✅ 已建**（收一份 `HookBus`）。
  - **可用性：** `hook-transport` ✅ 已建（`slots["hook-transport"].impl` 收一份 `HookBus`）。完整槽位状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)。
- **可配（登记时逐条给）：** 挂哪个时机；`timeoutMs`（缺省 30 秒，长等待分段计时，Infinity 不设总线截止时间）；`forSession` 钉一条会话；`toolFilter` 只给点名的工具；`blocking`（门前那几个点缺省挡，事后那几个点缺省不等不挡）；`register(…, { replace: true })` 热替换同 id 那一条。命令型钩子的环境名单、超时由 `commandHook` 的 spec 给。
- **不可配（硬边界）：** 钩子**只能加严**，返回允许盖不过硬拒绝。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/bus.ts` — 登记与触发。**按登记顺序执行**（无序并行会让「谁先改写」变成不确定的）；`allow` 只是最后一档的允许，**盖不过硬拒绝**，硬拒绝时连钩子都不跑；`rewrite` 一定作废旧批准，且支持「一边改输入一边仍要求询问」；`later` 单独是一种状态，**不是允许**，但已被拒的不能被它拖成待定；**超时和出错按失败算，不按放行算**——一个挂掉的钩子把拒绝变成允许，是这块最不能有的行为；未装配时次数为零、地板原样返回。

  **事后那几个点默认不等、不挡**（`tool-after`、`tool-failed`、`session-start`、`session-end`、`session-stop-failed`、`subagent-end`，`D-52`）：没写 `blocking` 的登记在后台按登记顺序跑，`fire` 不等它们，回执里记成 `detached`；它们挂了、超时了、说了什么都不改这一次的处置，也不拖慢业务。挂了、超时了或说了 `deny` 的，`createHookBus({ onDetachedTrouble })` 叫一声（只带钩子 id、触发点、结果码，不带输入和理由）；Runtime 内置的那条总线把它记成审计 `hook-detached-failed`（进 `ledgerFailures` 与 audit sink / exporter），App 自带的总线自己管。明写 `blocking: true` 的等待回答。事后触发只影响钩子回执，不改已提交的业务结果。门前那几个点照旧默认挡。先筛（`forSession`、`toolFilter`）再拷输入：没被叫到的不拷，一条都没有就零拷贝。

按调用链的实际重入深度区分递归和并发。独立调用即使在同一会话也不共用递归计数。Node 的异步上下文跨 await，WebView 只保证同步栈和直接捕获的作用域。

  **后台那一侧另有三条**：每条钩子在每条会话上一条队，同一条钩子按发生顺序看事件；每条会话默认积压 256 个，可用 HookBusOptions.maxDetachedBacklogPerSession 调整，满了这一次记 `skipped`、不挡任何门前的调用；事后处理器再调用工具或开新任务时，按实际嵌套的次数截断。不同会话共享一个慢处理器不会互相占用递归深度。Node 的异步上下文跟随处理器创建的后续任务。没有异步上下文的 WebView 仅能识别同步嵌套和在处理器内直接创建的调用器、会话。App 把另一次调用交给外部事件调度时，应自行避免循环。

  **每次触发说得出这一次是谁的**（`HookContext.origin`，和副作用那一侧同一份 `EffectOrigin`），而且**登记时钉得住一条会话**（`forSession`）。两样是一件事的两半：归属让处理器**看得出**这一次是谁的，钉会话让它**根本不会被叫到**——到了处理器手里，它已经看见别人的工具名和参数了，那时候「别看错」已经晚了。认不出归属时钉过的不响（朝关着的方向错），没被叫到的不算进 `ran`。

  只读工具也先走 `tool-before`。改写后的参数仍按工具声明校验，拒绝与暂缓都不执行。

  **`tool-before` 的处理器可以在这里等**（等人交还界面、等一样东西腾出来）：`timeoutMs` 写多久就等多久，`HookContext.signal` 在这一跑停下时掐掉。一停，`fire` 立刻抛 `CANCELLED`，不再等它回话，也不叫后面的钩子；工具执行次数为零。所以取消、撤权和关机不会反过来等一条正在等人的钩子。

## 旧实现做过什么（行为参考）

下面是 `hooks` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **钩子定义。** id、版本、优先级、监听哪些事件、handler（callback 或 command-template）、retry-safety（pure / 按投递键幂等 / 非幂等）、可选 filter。状态 active / disabled / tombstoned。
- **事件很少。** 只认 PreToolUse、PostToolUse、PostToolUseFailure、SessionStart、SessionEnd、Stop、StopFailure。turn、iteration、run、call 是信封上越叠越具体的上下文，**不是新事件类型**。
- **跑完要有说法。** outcome 是 continue、block 或 rewrite 输入。receipt 记 prepared / running / continued / blocked / failed / reconciliation_required 以及是否重放。失败策略按事件决定是否 fail-closed。
- **不能套娃套爆。** reentrancy 栈最多 8 层；多钩子按 order 排，**不靠注册顺序碰运气**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

### 触发与归属

同一次执行报错仍投 `tool-after`（`input.ok=false`），再投 `tool-failed`，两者共享 SDK 分配的 `invocationId`。仅前者带原有入参，后者只给失败标志和安全码。按此编号关联两次通知，计费与副作用仍只看各自原回执。成功只投 after。直接工具调用没有 Run 时照样可关联。

`session-start` 表示新建（含分叉与导入）、恢复 active 或交接接任；`session-end` 表示活跃会话归档、清除或交出。打开、重播、不改状态的重复操作和 Runtime 关机不发。`session-stop-failed` 表示本次 Run 已以 failed 终止，并已提交终态；只附 Session、Run 和安全码，不带回答或失败原文。取消和正常的停止门拦下继续不算失败。它们都是只观察通知，默认随原总线异步投递，无跨重启补发。

每次自然收尾均调用已注册的 session-stop。拒绝仍消耗原 Run 轮次，预算耗尽报告 AGENT_BUDGET_EXCEEDED，不能替 App 放行。

readVerdict(text, maxChars?) 和三类传输的 maxOutputChars 可显式限定裁决字符数。未设置时按 Host 实际接收的完整内容解析，MAX_VERDICT_CHARS 为 Infinity。超出应用额度时整份失败，禁止拿截断后的前缀当作裁决。实际网络及命令输出仍由 Host 控制。

HTTP Hook 创建时固定目标、引用、超时和输出额度。Host 取消时不采纳前缀，应用明确设定的额度超出时报 HOOK_VERDICT_UNREADABLE。
