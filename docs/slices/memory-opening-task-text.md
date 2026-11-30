# 记忆开场召回：App 给的任务语境与空常驻

> **2026-11-29（113-7）：** 本页描述的`memoryStorageFormat: "indexed-v1"` 等 Node 存储选项已被替换为单一 SQLite 存储引擎（无格式开关）（见 [`slimming-batch-113.md`](./slimming-batch-113.md) `PS-09`）。下文保留原文作历史记录。

状态：2026-11-14，前两项已实现并验证；「多范围公平取候选」试做后测得不成立，已撤回，记在下面。消费方是 Molis Work 记忆方案 P2-02（`specs/prologue-memory-strategy/spec.md` §15，第 62 批「请 Prologue 补的清单」第 1、2 项）。补强 [写入与召回](../product/requirements/modules/memory/write-recall.md) 分册里开场组合召回的既有合同（[S3-C2a](memory-strategy.md#s3-c2a同一-run-的开场读取组合)）；用户 2026-11-14 明确要求先做。

## 为什么现在做

Molis 助理已经备好「任务 + 工作标题」作为召回查询，但开轮配方没有地方放它，SDK 只拿开场消息召回。「照上次那个格式」这类短话几乎没有可匹配的词。另外 Molis 的配方固定带 `resident: []`，SDK 见到就为一个空列表走一次完整召回：开窗、两次 `authorizeRecall`、一次空的 canonical 复核。Molis P0 的暖读 Context 组装增量差 1.1 ms 没过门，这一笔是每轮都付的。

## 合同

主人：Memory 拥有召回与回执；Agent 开跑时冻结配方；装配根（`composition/core/agent-memory-context.ts`）按配方选择。调用链：`startAgentRun({ agent: { memory } })` → `freezeStart` → `chooseMemory` → `MemoryStore.recall` → Host storage。

- **`agent.memory.taskText`。** 可信 App 给的开场召回文本，有界（`MEMORY_TASK_TEXT_MAX_CHARS` = 2000，公开导出），非空。给了就用它**代替**开场消息作为召回查询；只影响相关性，范围、分类、权限照旧求交。冻进开始事实与指纹（只有给了才出现，旧指纹不变）。只在这一跑真会按文本召回时才收：与 `skip: true`、`pinned`、或组合配方里 `task !== true` 同给即 `AGENT_START_INVALID`，在任何记忆 I/O 之前。
- **`memory-recalled.retrieval.queryFrom`。** 按文本召回时记查询从哪来：`app` 或 `messages`；按引用读（resident、pinned）没有这一项。事件校验同步收这个可选字段。
- **空常驻不召回。** 组合配方里 `resident: []` 不再调 `recall`：零存储读取、零授权往返，但照样留下同一个 `…:resident` 回执，`outcome: "none"`。读一个空集合不需要授权，这不放宽任何边界。

按 §3.7：上限是笼子；召回算法（recaller 槽）可换；App 决定给什么任务语境、要不要常驻；人在 App 里选的东西只经 App 进来。

## 撤回：多范围公平取候选

原想法：多 scope 召回时按配额轮转取候选，避免先扫的大个人库占满候选额度。按 scope 轮转实现后，在 `indexed-v1` 与通用 Node 存储上实测：**所有 scope 的记忆行在同一个 kind 列表里**，每个 scope 的游标都从头翻同一份列表、再按 scope 过滤。于是轮转并不能让小 scope 早一点被读到（30 条个人 + 2 条项目、候选上限 10：项目两条仍然一条没进；页数从 1 变成 7）。真要公平，需要 Host 能按 scope 区间列出记忆行，那是 Host 存储窄口的变化，不在本项范围。现状同时说明了一笔浪费：查 `[个人, 项目]` 时第二个 scope 会把第一个 scope 已经翻过的行再翻一遍。两件事都记回分册「应有」，代码已撤回、原测试未改。

## 验证

- `packages/sdk/test/memory-run-composition.live.test.ts`（真实 Node 存储与本机 HTTP 模型）：原 18 条照过；新增空常驻时 `authorizeRecall` 只为 task 被问、resident 回执 `outcome: "none"` 且无 `queryFrom`、task 回执 `queryFrom: "messages"`；`taskText` 与开场消息不相干时零注入且 `queryFrom: "app"`，相干时注入对应条目；八种非法或用不上的 `taskText` 在零存储读取、零授权、零模型请求时被拒。
- 公开 API 快照随本次更新。
