# 旧工具观察微压缩：每轮发出前把较旧的观察收成短标记，最近几轮保留全文

> 状态：done（2026-09-30）。队列项：[压缩](../product/requirements/kernel/context/compaction.md)「还缺什么」里的应有「微压缩旧工具结果」由应有落地；来源是 2026-09-30 对照别家 harness 的第 12 项。

## 完成后能做什么

一条长的编码会话里，模型每轮看到的请求体不再把几十轮前读过的整个文件原样带着：**最近 N 轮**（默认 4）的工具观察全文保留，更早的、超过 `minBytes`（默认 512 字节）的观察在**发出前**收成一行短标记（`[observation compacted: read (c1) — 8 KB; call it again if you need it]`）。**不调模型、不删事件账**：账上每条 `tool-result` 原样都在，循环内存里的历史也一字不改，压的只是这一次请求的投影。真正的摘要压缩（`context-compaction` 槽）照旧，两者叠加。

## 当前问题与证据

- [compaction.md](../product/requirements/kernel/context/compaction.md) 标应有：「每轮发出前把较旧的工具观察收成短标记，最近若干轮保留全文；不调模型、不删事件账。」
- 现役每轮把全部历史原样发出，只有超预算时才调摘要器。Claude Code / Codex 都在发出前对旧观察做这种确定性收窄。

## 调用链与写主人

```text
循环 wire() → microCompactObservations(history, config.context.microCompaction) → historyToWire → 请求体
```

- 判据与标记归 `context/core/compaction.ts`（纯函数，泛型只认 `kind / text / name / callId / preserve / retained` 几个字段，不认识 Agent 的记录类型）；循环只在发出那一刻套一层。
- 阈值归 `config.context.microCompaction`。

## 四层

- **硬边界：** 事件账不动、循环历史不动；`preserve` / `retained` 的记录不碰；只收工具观察，不碰人的话与助手的话；标记里没有原文。
- **可替换：** 无新槽。
- **App 可配：** `config.context.microCompaction.keepRecentTurns`（默认 4）、`minBytes`（默认 512）。`keepRecentTurns` 极大即关掉。
- **用户可调：** 无。

## 包含

- `MicroCompactionLimits`、`DEFAULT_MICRO_COMPACTION`、`microCompactObservations`；循环 `guards.microCompaction`；配置项；分册、README、队列、切片索引。

## 不包含

- 按 token 精确预算的收窄（那是摘要压缩的事）；对已发出请求的重写；事件。

## 允许修改路径

`packages/sdk/src/context/core/{compaction,index}.ts`、`context/api/index.ts`、`agent/core/loop.ts`、`runtime/core/config.ts`、`composition/core/runtime.ts`、`src/index.ts`；测试 `packages/sdk/test/context-micro-compaction.test.ts`、`context-micro-compaction.live.test.ts`；文档 `docs/product/requirements/kernel/context/compaction.md`、`packages/sdk/src/context/README.md`、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：第 6 轮的请求体里，前 2 轮的大观察是标记、后 4 轮全文；账上 6 条 `tool-result` 全文都在。
- 失败：无新失败路径（纯投影）；配置不是正整数在创建 Runtime 时拒。
- 取消 / 恢复：不变。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/context-micro-compaction.test.ts packages/sdk/test/context-micro-compaction.live.test.ts packages/sdk/test/agent-compaction-public.test.ts packages/sdk/test/compaction-retention.test.ts`。
2. 真实 Node Host：真文件读六轮，第六轮请求体里旧观察是标记，磁盘上的事件账全文都在。
3. 变异：去掉收窄、忽略 `minBytes`、轮数算错，对应用例变红。

## 落地记录

- 代码：`context/core/compaction.ts` 的 `microCompactObservations`（泛型纯函数，从末尾按 `assistant-tools` 批次数轮，`preserve` / `retained` 不碰，标记只有工具名、调用 id、原大小）、`MicroCompactionLimits`、`DEFAULT_MICRO_COMPACTION`；循环 `wire()` 发出前套一层（`guards.microCompaction`，不给就不收）；`config.context.microCompaction`（嵌套合并）；装配根按这一跑的配置传入。
- 证据：`context-micro-compaction.test.ts` 7 条（纯函数 4 条：收窄与不含原文、轮数不够 / 全是小观察原样返回同一份、preserve / retained 与人话不碰、默认值；经循环 3 条：读六次前两次是标记后四次全文且事件账六条全文、`keepRecentTurns: 1`、`minBytes` 抬高则不收）；`context-micro-compaction.live.test.ts` 1 条真实 Node Host（真文件读六次，磁盘事件账回放六条全文）。四处变异各自敏感：从不收窄 4 红、忽略 `minBytes` 2 红、轮数少算一轮 4 红、循环不套这一层 2 红。
- 说明：每轮恰好有一批观察从「全文」翻成「标记」，Prompt cache 的前缀在那一条之前仍然有效；标记本身固定短，不含原文。
- 未跑：真实 Provider。
