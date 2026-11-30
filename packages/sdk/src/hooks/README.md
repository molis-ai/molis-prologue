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
  - **可用性：** `hook-transport` ✅ 已建（`slots["hook-transport"].impl` 收一份 `HookBus`）。**别读成「今天就能换」**——判据和整张表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（登记时逐条给）：** 挂哪个时机；`timeoutMs`（缺省 30 秒，超过 JS 定时器上限的夹到上限）；`forSession` 钉一条会话；`toolFilter` 只给点名的工具；`blocking`（门前那几个点缺省挡，事后那几个点缺省不等不挡）；`register(…, { replace: true })` 热替换同 id 那一条。命令型钩子的环境名单、超时由 `commandHook` 的 spec 给。
- **不可配（硬边界）：** 钩子**只能加严**，返回允许盖不过硬拒绝。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/bus.ts` — 登记与触发。**按登记顺序执行**（无序并行会让「谁先改写」变成不确定的）；`allow` 只是最后一档的允许，**盖不过硬拒绝**，硬拒绝时连钩子都不跑；`rewrite` 一定作废旧批准，且支持「一边改输入一边仍要求询问」；`later` 单独是一种状态，**不是允许**，但已被拒的不能被它拖成待定；**超时和出错按失败算，不按放行算**——一个挂掉的钩子把拒绝变成允许，是这块最不能有的行为；未装配时次数为零、地板原样返回。

  **事后那几个点默认不等、不挡**（`tool-after`、`tool-failed`、`session-start`、`session-end`、`subagent-end`，`D-52`）：没写 `blocking` 的登记在后台按登记顺序跑，`fire` 不等它们，回执里记成 `detached`；它们挂了、超时了、说了什么都不改这一次的处置，也不拖慢业务。挂了、超时了或说了 `deny` 的，`createHookBus({ onDetachedTrouble })` 叫一声（只带钩子 id、触发点、结果码，不带输入和理由）；Runtime 内置的那条总线把它记成审计 `hook-detached-failed`（进 `ledgerFailures` 与 audit sink / exporter），App 自带的总线自己管。明写 `blocking: true` 的照旧等、失败按挡住算。门前那几个点照旧默认挡。先筛（`forSession`、`toolFilter`）再拷输入：没被叫到的不拷，一条都没有就零拷贝。

  **递归护栏按会话计**（`PL-19`）：同步重入最多 8 层；同一条会话同时在跑的门前触发最多 64 个，满了这一次按失败挡住。别的会话忙不影响这一条会话；说不出会话的那几次共用一格。

  **后台那一侧另有三条**：每条钩子在每条会话上一条队，同一条钩子按发生顺序看事件；每条会话最多积压 256 个，满了这一次记 `skipped`、不挡任何门前的调用；事后钩子在自己里面又去调工具（一跑之外）按**代**截——触发时后台正有钩子在跑就记成下一代，到 8 代不再排、记 `skipped`（一跑里模型发起的调用不按这条算）。`close()` 不再排新的后台钩子、丢掉排着的、掐掉在跑那几条的 `HookContext.signal`，最多等 `waitMs`（缺省 5 秒）；内置三种执行器见 `signal` 已掐就不再起外部的活。

  **每次触发说得出这一次是谁的**（`HookContext.origin`，和副作用那一侧同一份 `EffectOrigin`），而且**登记时钉得住一条会话**（`forSession`）。两样是一件事的两半：归属让处理器**看得出**这一次是谁的，钉会话让它**根本不会被叫到**——到了处理器手里，它已经看见别人的工具名和参数了，那时候「别看错」已经晚了。认不出归属时钉过的不响（朝关着的方向错），没被叫到的不算进 `ran`。

  **`read` 那一档的工具 `tool-before` 不响**：`invoke.ts` 在那一档上早退，不过副作用链也就到不了钩子。这不是这一册决定的，但读这份文件的人会以为「调用前必响」，所以记在这儿——详见分册那一节。

## 旧实现做过什么（行为参考）

下面是 `hooks` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **钩子定义。** id、版本、优先级、监听哪些事件、handler（callback 或 command-template）、retry-safety（pure / 按投递键幂等 / 非幂等）、可选 filter。状态 active / disabled / tombstoned。
- **事件很少。** 只认 PreToolUse、PostToolUse、PostToolUseFailure、SessionStart、SessionEnd、Stop、StopFailure。turn、iteration、run、call 是信封上越叠越具体的上下文，**不是新事件类型**。
- **跑完要有说法。** outcome 是 continue、block 或 rewrite 输入。receipt 记 prepared / running / continued / blocked / failed / reconciliation_required 以及是否重放。失败策略按事件决定是否 fail-closed。
- **不能套娃套爆。** reentrancy 栈最多 8 层；多钩子按 order 排，**不靠注册顺序碰运气**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
