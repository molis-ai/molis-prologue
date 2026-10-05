# memory

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/memory/`](../../../../docs/product/requirements/modules/memory.md)
> 进入队列：第 15 段

## 唯一职责

长期记忆的写入、召回、热缓存和提炼。

正式写入口可带 `idempotencyKey`，按 scope/owner/key 固定首次记录与输入；重试回放，内容或批准来源不同拒绝，已删除的不复活。候选接受/晋升使用候选 id，因此正式写入后候选状态保存失败可补交，且不会重复创建记忆。候选决定由同一箱串行处理。见 [修复合同](../../../../docs/slices/runtime-quality-repair.md)。

## 不拥有

不是模型 Prompt cache，不是上下文摘要，不是大结果分块。默认不悄悄记。

## 可配与可换

- **槽（可换执行逻辑）：** 记忆后端走 `vectorRecall`（半个槽，只覆盖向量那一半）。
- **可配（`config.<模块>`）：** `config.memory.extraction`（默认关——「默认自动记」这一档本来就不该有）。自动晋升的门闩是**第 2 层的实现注入**（`createRuntime({ memoryPromotion })`），不给就是关；晋升仍走同一写入口且记为策略批准。条数上限、提炼频率、召回条数**还没有**，等本模块推进时一起定，别先加空字段。
- **不可配（硬边界）：** 记忆写入范围与写策略由场景包声明，没有「默认自动记」这一档。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/memory.ts` — 写入、召回、热缓存、提炼。**没有向量后端就退关键词，而且回执如实说是哪一种**——报成向量等于假装已经向量化。删除先墓碑，**而且每一次写改删都显式清掉热缓存里那一条**：删了持久条目缓存还能命中，用户会看到自己删掉的东西被再次注入。预算不够先裁缓存，**裁掉 ≠ 删持久**。提炼**默认关**，关着时调用次数为零；接受**只委托同一个写入口**，模型不能自己批准自己。

## 旧实现做过什么（行为参考）

下面是 `memory` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **一条记忆。** scope（owner / app / 某 character / 某 session）、状态（active / tombstoned / purge_pending / purged）、内容、标签、时间、和产物的关系。按 owner CAS 写入，删除同样比版本。
- **先候选，再收下。** candidate 是 prepared / accepted / rejected / expired。**Agent 想记一件事，先立候选，人接受了才变成正式条目。**
- **怎么找。** query-strategy：keyword / full_text / vector / auto，带 query-limit。检索实现可以换，写入仍只有这一处 owner。
- **导出要脱敏。** 可选带不带正文；redaction-profile 是 standard 或 private。删一个 scope 要写原因，不静默清空。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
