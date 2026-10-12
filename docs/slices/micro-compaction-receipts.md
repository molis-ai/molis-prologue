# 微压缩不收改世界那一笔的回执：拿不回来的观察不换成「需要就再调」

> 状态：done（2026-10-09）。补 [旧工具观察微压缩](./context-micro-compaction.md)；需求见 [压缩](../product/requirements/kernel/context/compaction.md)「微压缩旧工具结果」。来源：消费 App（Molis Work）升级评估第 5 项——先改一次再读五次，最后一次请求里那笔修改的回执被换成 `call it again if you need it`，对象 id、版本和「不要重试」都没了。

## 完成后能做什么

微压缩照旧把较旧的大观察收成短标记，但**只收能再调一次拿回来的那一档**（`safe-read`：读、搜、列……）。改世界的调用（写文件、派出、对外投递、App 的修改动作）留下的回执，以及结果未知的那条，**原样留在请求里**：它是模型知道「已经做过了、做成什么样」的唯一凭据，标记上那句「需要就再调」对它就是「再做一遍」。

## 调用链与写主人

```text
循环跑完一条工具调用 → toolResultRecord({ ..., rereadable: registrationOf(name).effectKind === "safe-read" })
每轮发出前 → microCompactObservations：rereadable === false 的不碰
```

- 判据仍归 `context/core/compaction.ts`（纯函数，多认一个字段 `rereadable`，不认识 Agent 的记录类型）；「这一档能不能再调」归循环在入历史时按冻住的目录答（`ToolInvoker.registrationOf`，流式边收边跑那一刀加的窄口）。
- 事件账、循环历史、摘要压缩都不变；`rereadable` 和 `preserve` / `retained` 一样只活在循环的历史里，送上线时剥掉。

## 四层

- **硬边界：** 拿不回来的回执不换成标记；结果未知（`EFFECT_RECONCILE_REQUIRED`）的那条同样不收。
- **可替换：** 无。
- **App 可配：** 无新配置；`keepRecentTurns` / `minBytes` 照旧只管能再读的那一档。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：`MicroCompactible.rereadable`、`AgentHistoryRecord.rereadable`、`toolResultRecord({ rereadable })`、循环入历史时按档位填；纯函数与经循环两条测试。
- 不包含：摘要压缩（`context-compaction` 槽）怎样挑原文——那归摘要器；按 token 精确预算；改世界的回执本身的大小上限（工具观察已有 `maxBytes` 与资源卸载）。

## 允许修改路径

`packages/sdk/src/context/core/compaction.ts`、`agent/core/compaction-history.ts`、`agent/core/loop-tools.ts`；`packages/sdk/test/context-micro-compaction.test.ts`；`docs/product/requirements/kernel/context/compaction.md`、`docs/slices/{requirement-order,README}.md`、本文件。

## 正常 / 失败 / 取消 / 恢复

- 正常：先改一次（App 的 `mutate-external` 工具，放行规则直接跑）再读五次，第七次请求里修改的回执全文在、最早那次读是标记；修改只发生一次。
- 失败 / 取消 / 恢复：不变（纯投影）。说不出档位的（没有 `registrationOf` 的循环）按原判据。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/context-micro-compaction.test.ts packages/sdk/test/context-micro-compaction.live.test.ts packages/sdk/test/agent-streaming-tools.test.ts packages/sdk/test/compaction-retention.test.ts`。
2. 变异：入历史时不填档位 → 经循环那条红；纯函数不认 `rereadable` → 两条红（2026-10-09 实测）。
