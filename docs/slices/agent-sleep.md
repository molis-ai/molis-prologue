# Run 内自节奏休眠：这一跑自己睡一段有界时间，到点从下一个模型边界接着

> 状态：done（2026-09-30）。队列项：[控制：停止、转向、排队](../product/requirements/engines/agent/control.md)「还缺什么」里的应有「同 Run 自节奏休眠」由应有落地；来源是 2026-09-30 对照别家 harness 的第 11 项。

## 完成后能做什么

模型（经闭集工具 `sleep { ms }`）或 App（经 `await control.sleep(ms)`）让**当前这一跑**睡一段有界时间：这一批工具跑完、到下一个模型边界就停住，到点自己接着跑——**不新开 Session，不排进等待队列，不靠 App 来叫**。睡着的时候取消 / 停止立刻生效（取消优先），App 也可以 `resume()` 提前叫醒；期间的转向排着队，醒来那一刻一次带上。上限由 `config.agent.sleep.maxMs` 定，超了当场失败、零变化。

它和上游刚并进来的「停靠等待」（`await-commands { park }`）是两件事：停靠是**结束这一跑**、把唤醒权交给条件与 App；休眠是**这一跑自己等一会儿**。要等某条后台命令用 `await-commands`；纯粹等时间（轮询一个外部系统、给人留一会儿）用 `sleep`。

## 当前问题与证据

- [control.md](../product/requirements/engines/agent/control.md) 标应有：「当前这一跑可以睡一段有界时间，到点从下一个模型边界接着，不新开 Session 也不另排队列。」
- 现役没有「睡」：模型要等时间只能空转调用工具；App 只能暂停（要人来恢复）。Codex / Claude Code 都有 sleep 类工具给模型自己定节奏。

## 调用链与写主人

```text
模型 sleep{ms} / App control.sleep(ms) → 控制面：核上限 → state = "sleeping"（untilMs 记着）→ hooks.onSleep(ms)
  → 装配根：setTimeout(unref) 到点 control.resume()；事件 agent-control{state:"sleeping", untilMs}
  → 循环：下一个模型边界 shouldHaltAtBoundary 为真 → waitForResume（和暂停同一条路）
  → 取消 / 停止：终态即刻，等待返回 false，照旧收尾；resume 提前叫醒
```

- **写主人：** 状态归 Agent 控制面（`agent/core/control.ts`）；定时器归装配根（域这一层不碰时钟也不起定时器）；上限归 `config.agent`。
- 闭集多一个名字 `sleep`（Tool 那一册的闭集 + 装配根的执行分支），`effectKind: safe-read`，不过副作用链——它什么都不改。

## 四层

- **硬边界：** 取消 / 停止盖过睡眠；睡眠不改冻住的配方；睡着也算这一跑的墙钟（`maxWallClockMs` 照扣）；超上限失败不截断。
- **可替换：** 无新槽（`agent-loop` 本来可换）。
- **App 可配：** `config.agent.sleep.maxMs`（默认 10 分钟）。
- **用户可调：** 人点「继续」归 App，落到 `resume()`。

## 包含

- `AgentControlState` 加 `sleeping`；`AgentControl.sleep(ms)`、`sleepUntilMs`；`resume()` 也能叫醒睡着的；`hooks.onSleep`。
- 事件 `agent-control` 的 `state` 加 `sleeping`，带 `untilMs`。
- 闭集工具 `sleep`；执行器经窄口 `sleep(ms)` 落到控制面。
- `config.agent.sleep.maxMs`。
- 分册、README、闭集文档、队列、切片索引。

## 不包含

- 跨重启的睡眠（进程死了就是被打断，走已有恢复）；转向提前叫醒（和暂停一致：排队，醒来带上）；把睡眠时间从墙钟里扣掉。

## 允许修改路径

`packages/sdk/src/agent/core/control.ts`、`model/core/types.ts`、`tool/core/system.ts`、`composition/core/{system-tools,runtime}.ts`、`runtime/core/config.ts`、`src/index.ts`；测试 `packages/sdk/test/agent-sleep.test.ts`、`agent-sleep.live.test.ts`；文档 `docs/product/requirements/engines/agent/control.md`、`modules/tool/system.md`、`packages/sdk/src/agent/README.md`、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：`sleep 200` → 工具回「sleeping until …」→ 这批工具跑完在边界停住 → 事件 `sleeping` → 到点自动 `running`，下一次模型调用在 200ms 之后。
- 失败：`ms` 不是正整数或超上限 → `AGENT_CONTROL_INVALID`，零变化；对已结束的跑调 → `RUN_NOT_RUNNING`。
- 取消：睡着时 `run.cancel()` → 立刻 `cancelled`，不等到点；`stop` 同理。
- 恢复：不跨重启；`resume()` 提前叫醒，定时器到点再来是空操作。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/agent-sleep.test.ts packages/sdk/test/agent-sleep.live.test.ts packages/sdk/test/agent-control-public.test.ts packages/sdk/test/control-terminal.test.ts packages/sdk/test/system-tools-closed-set.test.ts`。
2. 真实 Node Host：睡 200ms 后第二次模型调用真的晚了 ≥ 200ms；睡着时取消 40ms 内收尾。
3. 变异：去掉边界停住、去掉定时器叫醒、去掉上限，对应用例变红。

## 落地记录

- 代码：控制面 `sleeping` 状态、`sleep(ms)`、`sleepUntilMs`、`hooks.onSleep` / `maxSleepMs`，`resume()` 也叫醒睡着的，`shouldHaltAtBoundary` 把睡着算进去（循环那条等待没改一行——和暂停走同一条路，取消 / 停止照旧优先）；装配根用 `setTimeout(unref)` 到点 `resume`，事件 `agent-control{sleeping, untilMs}`；闭集工具 `sleep` 与执行分支；`config.agent.sleep.maxMs`（默认 10 分钟）。
- 证据：`agent-sleep.test.ts` 7 条（到点接着且第二次请求真的晚了、睡着取消即刻、`resume` 提前叫醒、超上限零变化、App 经 `control.sleep`、非法入参与已结束的跑、闭集在场）；`agent-sleep.live.test.ts` 2 条真实 Node Host 真定时器（晚 ≥200ms；睡着取消 500ms 内收尾）。三处变异各自敏感：不在边界停住 2 红、定时器不等到点 2 红、去掉上限 1 红。
- 一个测试写法上的教训：`startAgentRun` 一返回这一跑就在 running，但循环可能还没到第一次模型调用——App 那一刻 `sleep` 落在第 0 轮的边界也对，所以量的是「睡下之后的请求都晚了」，不是「第二次比第一次晚」。
- 未跑：真实 Provider。

2026-09-30 补充：`control.sleep(ms)` 改为异步——「现在几点」经 `hooks.onSleep` 从 Host 的钟读（`runtime.readClock()`），装配根不再直取 `Date.now()`；现役结构测试「领域不直取系统随机源和系统时钟」重新绿。读钟那一瞬里这一跑结束的，不进 `sleeping`，当场失败。
