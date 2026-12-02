# 起步少写、不排队（任务板重构 T6）

见 [任务板重构](../taskboard-refactor.md) T6。开跑与派子任务起跑前少一笔写、少一次排队，公开类型不变。

## A. 必须改

无。

## B. 行为变了

1. **开跑解析一笔写成，不再卡在 `pending`。** `agent-start` 的幂等记录原来先写占位、再写完成；现在一笔写成「完成」。
   - 写坏了：账上什么都不留（`inspectIdempotent` 是 `absent`、`findAgentStart` 是 `undefined`），同键再开跑照常成功，不再报 `STORAGE_RECONCILE_REQUIRED`，也不用 App 调 `releaseIdempotent`。
   - 同键并发：解析只写进一笔（条件写）。同指纹的后到一方回放同一份；指纹不同的那一方报 `RUNTIME_IDEMPOTENCY_CONFLICT`，不变。**并发同键的第二次开跑不再报 `STORAGE_RECONCILE_REQUIRED` / `STORAGE_CONFLICT`，和先后重发一样回放并起跑**；防重复起跑仍由 `SESSION_RUN_ACTIVE` 与派子任务自己的幂等负责。这本账记的是「这个键解析成了什么」，不是「这个键只起一跑」。
   - 旧版本留下的 `pending` / 读不出的行照旧报 `STORAGE_RECONCILE_REQUIRED`，照旧可以 `releaseIdempotent` 放开；已完成的仍不能放。
   - **Work 侧（A 线换包时核）**：① 依赖「开跑卡 `pending` → `STORAGE_RECONCILE_REQUIRED`」的地方（提示对账、自动放开再重试）：新写的键不会再进这个状态。② 把开跑键当去重用的地方（指望同键第二次开跑报错、不起跑）：同键并发与先后重发都会起跑。
2. **孩子的权限身份不挡起跑。** 挂了 `createRuntime({ permissions })` 时，派子任务 / 分叉定下的孩子身份本进程当场认，落盘在后台写；写坏照旧记 `permission-record-failed`、孩子照常跑；`shutdown()` 等它写完。唯一的差别：这一笔还没写完进程就崩了，重启后这条孩子会话说不出是谁（按「问人」）——和写坏时一样，是现成的失败路径。
3. **不读父亲的分叉不排父会话的写队。** `inheritance: "none"`、不让引擎生成摘要的分叉（子任务默认就是）不再等父会话还没落完的过程块。父会话正在清除或归档时照旧拒（`SESSION_NOT_ACTIVE`，什么都不建）。带历史、带条目或要生成摘要的分叉照旧排队。

## C. 新增

无（`recordIdempotent` 只在 SDK 内部）。

## D. 注意事项

- 起跑前少的是：幂等占位一笔、身份那一次「读 + 写」的等待、父会话写队的等待。孩子会话记录、开始记录、子任务关系行（`holdChildStart`）、板上的绑定照旧在第一次模型请求之前落盘。
