# Slice：无界面 / 后台

> **2026-11-29（113-7）：** 本页描述的`createHeadlessHost` 独立装配已被替换为`createNodeHost({ detached, allowedRoots, envCredentials })` 的三个选项（`intake` 保留）（见 [`slimming-batch-113.md`](./slimming-batch-113.md) `HP-22`）。下文保留原文作历史记录。

> 状态：done（2026-09-30）
> 需求：[无界面 / 后台](../product/requirements/scenarios/headless.md)
> 队列位置：第 18 段最后一格
> 落点：**没有新功能项，不新增包，不改 SDK 代码。** 只加验收：`packages/sdk/test/headless-scenario.live.test.ts`、`packages/sdk/test/fixtures/headless-child.mjs`。

## 完成后能做什么

一个没有窗口、没有聊天壳的 Node 进程（CI 或本机服务）能创建 Runtime、把 Agent 跑到终态、把终态和回执写进日志；能往本机队列排一条任务后退出，由之后起来的另一个无窗口进程从盘上读回队列、到点触发；队列里正在跑的那一条被强杀后，重开进对账而不是重跑；心跳只在进程活着时续跑；Runtime 说得清「关窗口还在不在跑」。

## 调用链和写主人

```text
无窗口进程（读 dist，没有 UI）
→ createHeadlessHost（roots 与 credentials 靠配置点名；钥匙从环境进去，读不回明文）
→ createRuntime（能力不足就失败；onQueuedWork 挂执行器）
→ Agent 跑到终态 → 终态与工具回执写日志

排任务：runtime.queue.enqueue（幂等键；落盘到 Host 存储，用墙钟）→ 进程退出
到点：另一个无窗口进程 createRuntime → 队列从盘上 hydrate → 定时器到点 → onQueuedWork → 唤醒原 Session 跑 Agent
被杀：正在跑的那一条在 hydrate 时是 `reconcile-required`——不是排着，也不是失败
```

写主人：队列行归 `orchestration/` 经 Host 存储落盘；钥匙和授权根归 Host；终态与回执归 Run 和 Session。

## §3.7 这一刀怎么分

- **硬边界**：握手合同和桌面一样、能力表照实不同；要缺失的能力就创建失败；没有沙箱就不宣称有；结果未知不自动重放；心跳不能冒充队列；钥匙读不回明文。
- **插件**：无界面 Host 本身（可装配件）；队列执行器 `onQueuedWork`；外部执行后端走编排已声明的口子（本刀不涉及）。
- **App 可配**：授权根名单、凭证的环境变量名、队列任务的到点时间和最大尝试次数、心跳节奏。
- **终端用户在 App 里调**：排什么任务、什么时候跑。无界面进程里没有人可点，这些全由配置给定。

## 验收各句，怎么验

| 验收句 | 证据 |
|---|---|
| 无窗口消费者能跑完一次函数或 Agent 并拿到终态 | **真实的无窗口子进程**：Agent 读真文件、`completed`，终态与工具回执写进日志，退出码 0；握手回执说 `detached: true`、没有原生选择器、沙箱不宣称；钥匙从环境进去，日志和 stdout 里都没有明文 |
| 心跳在进程内存活时能续跑 | 进程内：心跳按节奏续上原来那条 Session，每一拍落在同一条会话上，第二拍带着第一拍的回答；Runtime 一关，次数为零，之后模型请求数也不再增加 |
| 一次任务能排进本机队列并在无窗口下被触发 | 进程 A 排任务后退出（同键再排回原来那条）；进程 B 之后起来、从盘上读回队列、到点才触发（不早于到点时间）、唤醒原 Session 跑到终态、只跑一次；再起进程 C：任务 `done`、没有再触发 |
| 进程杀掉后，未知副作用进入对账 | 进程在执行器里（任务进行中）被 SIGKILL：新进程读回队列，那一条是 `reconcile-required`、`runs: 1`；带执行器的进程再起来、等过到点时间，执行器不被叫，模型一次没调；状态再重开一次不变 |
| 不得用本场景证明桌面沙箱，也不得用心跳冒充可脱离前台的队列 | 无界面 Host 上 `require: ["sandbox"]` 创建失败（`HOST_CAPABILITY_MISSING`），`require: ["resource.intake"]` 也一样，模型零调用；桌面 Host 上 `claim()` 回「不能」并说明要无界面进程，登记一条心跳后回答不变；只有无界面 Host 回「能」 |

## 发现的边界（不是缺陷，但要说清）

1. **「未知副作用进入对账」在这里验到的是队列任务这一层。** 执行器开始了、没有结果就被杀，那一条是 `reconcile-required`。外部动作这一层（一次抓取、一次改库）被杀后的 `unknown` 与不重放，分别在研究场景和数据工作台场景里、同一条副作用链上验过，这里不重复。
2. **只验了 Agent，没验 Function。** 验收句写「函数或 Agent」；Function 引擎走同一个 Host 和同一条链，但这一刀没有单独起一个无窗口的 Function 进程。
3. **心跳在 Runtime 关掉之后的静默由好几层共同保证**（定时器拆除、`tick` 对状态的检查、每一拍重新打开原会话）。验收钉的是可观察的结果——关了之后没有拍、没有模型请求；单去掉其中一两层不会让它变红，这是纵深，不是缺口。
4. **没有真实钥匙串和真实沙箱。** 无界面 Host 里这两样都不是 `present`，所以这一刀不证明它们；桌面证据另记。

## 包含 / 不包含

包含：上面五句验收的真实进程证据；队列的跨进程触发与强杀恢复；无界面形态的能力诚实。

不包含：外部执行后端的真实容器；定时任务的重复规则（本刀只验一次性到点）；云虚拟机；Tauri 原生 Host。

## 验证

```bash
pnpm build        # 子进程读 dist，先构建
pnpm exec vitest run packages/sdk/test/headless-scenario.live.test.ts
pnpm exec tsc -p tsconfig.typecheck.json
```

**6 条**，真实无窗口子进程、真实磁盘落盘的队列、真实 SIGKILL；模型是脚本化的回环服务，不依赖 Key 或公网。

**变异验证**（改一处、对应测试变红、随后从 git 还原；子进程读 dist，所以子进程一侧的每次改动都重新构建）：

- 队列的 `claim()` 恒说「能」→ 1 条红
- 重开时把「正在跑」的任务重新排队（等于自动重放）→ 强杀那条红
- 同一个幂等键再排一条新任务 → 2 条红
- 无界面 Host 不再报 `detached` → 3 条红
- 心跳：见上面第 3 条边界，多层共同保证，去掉两层不变红。

**未跑**：Function 的无窗口进程、外部执行后端的真实容器、定时任务重复规则、Tauri 原生 Host、Windows。

## 完成标准

上面三条命令全绿；五句验收各有对应证据；发现的边界写进了这里。
