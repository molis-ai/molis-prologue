# memory

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/memory/`](../../../../docs/product/requirements/modules/memory.md)
> 进入队列：第 15 段

## 唯一职责

长期记忆的写入、召回、热缓存和提炼。

## 不拥有

不是模型 Prompt cache，不是上下文摘要，不是大结果分块。默认不悄悄记。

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
