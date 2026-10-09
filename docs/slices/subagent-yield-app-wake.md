# 让出之后的续跑可以归 App：Runtime 写回报告，把「谁回来了」交给 App，由它自己起那一跑

> 状态：done（2026-10-09）。补 [子任务后台化与父亲让出](./subagent-writeback.md)；需求见 [子 Agent](../product/requirements/engines/orchestration/subagent.md)「父会话让出」。来源：消费 App（Molis Work）升级评估第 13 项——Runtime 替它在父 Session 上起的续跑没有经过它自己的开跑：没有启动记录、派出前的授权复核、项目工作登记和审查桥，重启后它认不出这一跑，只能把会话挡住待核对；`onWake` 在那一跑起来之后才通知，管不住第一次派出。

## 完成后能做什么

App 给 `startAgentRun({ subagents: { onYieldSettled } })`：父跑照旧可以让出（`completed{yielded}`）。让给的孩子到终态时，Runtime **不在父 Session 上自己起续跑**，而是：

1. 照「父跑已收工」那条路把报告写进父 Session 的**下一轮上下文**（投递 + Session 写入口，落盘，同一个孩子只写一次）；
2. 把手上 `wake` 记 `handed`；
3. 调 `onYieldSettled({ child, report, parentSession })` 告诉 App 谁回来了。

App 经自己的开跑（它自己的授权、记录、预算、审查）起续跑——什么时候起、等不等别的孩子，归它；那一跑开跑时照常收下排着的报告。不给 `onYieldSettled` 就是原来的 Runtime 叫醒，一个字不变。

## 调用链与写主人

```text
孩子终态 → onChildSettled → deliver → wake()
  父跑不是让出收的工 → skipped + 写回（不变）
  给了 onYieldSettled → 写回（inject，落盘）→ noteWake(handed) → onYieldSettled(...)
  否则 → wakeRun（不变）
```

- 写回与「一次」仍归 `composition/core/subagent-writeback.ts`；续跑归 App；`SubagentWake.state` 多一个 `handed`（编排登记表的把手）。
- 写回失败：照旧记 `subagent-writeback-failed`，**不调** `onYieldSettled`（没写进下一轮就不能说「回来了」）；观察口自己炸了记 `subagent-yield-observer`，写回不受影响。

## 四层

- **硬边界：** 先写回再交给 App；写回失败不交；同一个孩子只写一次；给了它就不再由 Runtime 起续跑。
- **可替换：** 续跑由谁起——Runtime（默认）或 App（`onYieldSettled`）。
- **App 可配：** 给不给这个观察口。
- **用户可调：** 无（让出由模型在工具里说，人的停止仍走原控制面）。

## 包含 / 不包含

- 包含：`SubagentRunOptions.onYieldSettled`、`SubagentWake.state: "handed"`、写回器分支与接线；两条测试（经公开入口、窄口直测）。
- 不包含：等齐几个孩子的策略（归 App）；跨重启的续跑（重启后没有在跑的孩子，靠的是写进 Session 的报告）；把 `yield` 参数从模型看见的工具形状里去掉。

## 允许修改路径

`packages/sdk/src/composition/core/{subagent-workspaces,subagent-writeback,agent-run-collaborators}.ts`、`orchestration/core/subagent.ts`；`packages/sdk/test/subagent-writeback.test.ts`；`docs/product/requirements/engines/orchestration/subagent.md`、`docs/slices/{requirement-order,README}.md`、本文件。

## 正常 / 失败 / 取消 / 恢复

- 正常：让出 → 孩子完成 → 没有 Runtime 起的续跑、把手 `handed`、排着一封注入 → App 起的下一跑请求体里有报告、注入被消费。
- 失败：写回失败不交；观察口炸了只记一条。
- 取消：父跑不是让出收的工 → `skipped`，照旧写回。
- 恢复：不变（不跨重启）。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/subagent-writeback.test.ts packages/sdk/test/subagent-writeback.live.test.ts packages/sdk/test/subagent-*.test.ts`。
2. 变异：去掉「给了就交给 App」分支 → 两条红（2026-10-09 实测）。
