# 子任务后台化与父亲让出：结果写回父亲，父亲可以先收工、等孩子叫醒

> 状态：done（2026-09-30）。队列项：[子 Agent](../product/requirements/engines/orchestration/subagent.md)「还缺什么」里两条应有——**后台完成回灌**、**父会话让出**——由应有落地；来源是 2026-09-30 对照别家 harness 的第 9 项之后的第 10 项。

## 完成后能做什么

1. **后台回灌。** 父亲把孩子丢到后台接着干别的；孩子一到终态，结果**自己回到父亲手上**，不必父亲记得去 `await-subagents`：父跑还在跑就附在下一次工具观察后面（确定性提醒），父跑已经收工就进父 Session 的**下一轮上下文**（走投递 + Session 自己的写入口，和跨会话注入同一条路）。
2. **父亲让出。** `dispatch-subagent { yield: true }`：派完这一批工具之后父跑在下一个模型边界**收工**（`completed`，事件上标着让给了谁），不一边等一边空转；孩子到终态时**Runtime 叫醒父亲**——在同一条 Session 上起一次续跑，孩子的结果就是那一轮的用户任务。App 经 `startAgentRun({ subagents: { onWake } })` 拿到被叫醒的那一跑，登记表把手上也写着。
3. **失败不回空。** 不管哪条路回来，文字都说得出 `state[ code]: summary` 和 **`session <id> run <id>`**——那是可续跑引用：父亲或 App 可以照着它转向、分叉、发信，而不是拿到一句「失败了」就没了下文。前台派出和 `await-subagents` 的文字也一并带上。

## 当前问题与证据

- [subagent.md](../product/requirements/engines/orchestration/subagent.md) 标应有两条：「子任务丢到后台，父亲继续干别的；子任务结束后结果写回父亲」「父亲派出子任务后结束本轮，把唤醒权交给子任务终态」。
- 现役：后台派出立刻回把手；提醒只说 `Subagent "k" is completed.`——没有摘要、没有引用，而且只在**同一跑**里、下一次工具观察时才有；父跑先收工的话孩子的结果只留在登记表里，模型看不见。没有让出。
- Claude Code 的后台子任务回灌、Codex 的 fork_turns、Pi 的「派完就结束这一轮」都是这两条的样子。

## 调用链与写主人

```text
孩子终态（surfaces 的 settle） → onChildSettled
  → 父跑还在跑：留给提醒（同一跑下一次工具观察）；父跑收工那一刻把没提醒过的孩子一次刷进 Session 下一轮
  → 父跑已收工：delivery.send(from 子 Session, to 父 Session, kind inject, key subagent-report:<ref>) → acceptInjection → Session.acceptInjected
  → 让出的孩子：wake → runtime.startAgentRun({ session: 父, history: "session", messages: [报告] , 同一份 agent/start/runTool }) → onWake
```

- **写主人：** 报告文字归编排（`describeSubagentReport`，一处）；写回和叫醒归装配根的一个小文件（`composition/core/subagent-writeback.ts`）——它只组合已有主人：投递箱、Session 写入口、`startAgentRun`。**不另开事件账，不另开第二条循环。**
- 让出的「收工」归 Agent 控制面与循环：`requestYield` → 下一个模型边界 `completed`。

## 四层

- **硬边界：** 写回走投递 + Session 自己的写入口（进的是下一轮上下文，不伪造历史）；同一个孩子只写回一次（投递幂等键 + Session 按信封去重）；叫醒复用同一个 `startAgentRun`（同一套 Session / Run / Effect / 门），Runtime 不活着、Session 不在、需对账就**不叫**——报告仍进下一轮上下文，不丢。
- **可替换：** 无新槽。`agent-loop` 槽本来可换；让出是内置循环的行为。
- **App 可配：** 无新阈值。`onWake` 是观察口，不是开关：不给也叫醒，只是没人拿到把手（登记表上仍查得到）。
- **用户可调：** 无。

## 包含

- `SubagentRequest.yield`、`dispatch-subagent` 的 `yield` 参数；`SubagentHandle.wake`；`describeSubagentReport`。
- `AgentControl.requestYield / takeYield`；循环在下一个模型边界以 `completed`（带 `yielded`）收工；事件类型加 `yielded`。
- 提醒正文改成完整报告；父跑收工时刷未提醒的；父跑已收工时投递回灌；让出的叫醒；`SubagentRunOptions.onWake`。
- 分册、队列、切片索引。

## 不包含

- 跨重启的叫醒（新进程里没有「在跑」的孩子）；心跳；后台**命令**（非子任务）终态的回灌。
- 让出之后父跑的用量 / 预算跨跑合并。

## 允许修改路径

`packages/sdk/src/orchestration/core/subagent.ts`、`agent/core/{control,loop}.ts`、`model/core/types.ts`、`tool/core/system.ts`、`composition/core/{system-tools,surfaces,runtime,subagent-workspaces,agent-context}.ts`、新 `composition/core/subagent-writeback.ts`、`observability/core/audit.ts`（加一种审计 kind：写回失败不能吞）、`src/index.ts`；测试 `packages/sdk/test/subagent-writeback.test.ts`、`subagent-writeback.live.test.ts`；文档 `docs/product/requirements/engines/orchestration/subagent.md`、`kernel/context/reminder.md`、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：后台孩子完成 → 父亲下一次观察或下一轮里有完整报告；让出 → 父跑 `completed{yielded}` → 孩子完成 → 父 Session 上多一跑，首条用户消息是报告，`onWake` 收到把手。
- 失败：孩子失败 → 报告带 `failed <code>` 和 session/run；叫醒起不来（Session 没了 / 需对账）→ 报告仍进下一轮上下文，把手上 `wake.state = "skipped" | "failed"` 带码。
- 取消：父亲取消 → 孩子照旧被掐；被掐的孩子报告也写回（`cancelled`）；父跑取消不叫醒。
- 恢复：写回落在 Session 的注入区（落盘），重启后下一轮仍带着。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/subagent-writeback.test.ts packages/sdk/test/subagent-writeback.live.test.ts packages/sdk/test/subagent-*.test.ts packages/sdk/test/reminder*.test.ts packages/sdk/test/agent-control*.test.ts`。
2. 真实 Node Host：让出后父跑收工、孩子完成叫醒、父 Session 上第二跑的请求体里有报告（真磁盘上的 Session）。
3. 变异测试：去掉「父跑收工时刷」、去掉「让出收工」、去掉「叫醒」，对应用例变红。

## 落地记录

- 代码：`describeSubagentReport`（一处拼，带 `resume: subagent … session … run …`）；`SubagentRequest.yield`、`SubagentHandle.wake`、登记表 `reportOf` / `noteWake`；控制面 `requestYield` / `takeYield`，循环在下一个模型边界 `completed{yielded}` 收工；`dispatch-subagent` 多 `yield` 参数；`subagent-writeback.ts`（父跑收工 → 投递 + `acceptInjection`；让出 → 同一 Session 续跑；叫不醒回落写回；失败进审计 `subagent-writeback-failed`）；提醒带完整回报；父跑收工时刷未提醒的；`SubagentRunOptions.onWake`。
- **顺手补的旧缺口**：已接受的注入只并进了 Run 记录的开场事件，循环发给模型的包里没有——本项的「父跑先收工」路径一上真实续跑就露出来了；现在装配根读 `pendingInjections()` 按 `cross-session` 进包（`agent-context.ts`），Session 仍在开跑那一刻清掉。
- **撞出来的第二个旧缺口（已修）**：写回最初经 `runtime.acceptInjection` 走 `sessions.open` **另开一个父 Session 实例**收信，它和 Run 收工那笔会话落盘并发提交同一条记录，两边都读到版本 1，后到的那笔 `STORAGE_CONFLICT`——而 Run 收工那笔一失败，终态事件永远发不出来（`subagent-workspaces` 的并发用例卡满 30 秒；在干净 HEAD worktree 上对照过，确认是本项引入）。修法两条：Session 内把 `commitPersisted` 串成**一条写链**，收信和开跑带走的读-改-写整段排进链里（并发收四封信一封不丢，真磁盘验过）；写回改经**父 Session 现有实例**的写入口收信，不另开实例。跨实例的并发仍归存储的锁（队列第 18 项）。
- 证据：`subagent-writeback.test.ts` 9 条（提醒回灌、父跑期间结束而之后没再调工具时收工那一刻刷进下一轮、父跑先收工进下一轮且下一跑看得见、让出与叫醒、失败不回空、写回窄口四条）；`subagent-writeback.live.test.ts` 3 条真实 Node Host（让出叫醒、真磁盘上换 Runtime 注入区还在、同实例并发收信无冲突）。已有 `subagent-character` / `subagent-fleet.live` 两处钉文字的断言按新格式改。
- 变异（六处各自敏感）：让出不在边界收工 1 红；父跑收工不刷未提醒的 1 红；让出的只写回不叫醒 3 红；提醒不带回报 1 红；收信不排进写链 2 红（live）；注入不进包 1 红。
- 未跑：真实 Provider；Tauri 桌面壳。
