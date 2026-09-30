# Turn 级变更摘要：这一轮实际改了哪些文件，从回执算出来，不靠模型口头汇报

> 状态：done（2026-09-30）。队列项：[完成证据](../product/requirements/modules/observability/evidence.md)「还缺什么」里的应有「Turn 级变更摘要」由应有落地；来源是 2026-09-30 对照别家 harness 的第 13 项。

## 完成后能做什么

每一轮工具批次跑完，Run 上多一条 `turn-changes` 事件：这一轮**真的**写过哪些文件——路径、写后字节数、盘上字节的 SHA-256、检查点 id——全部从写入回执算出来，模型说了什么不算数。App 拿它画「本轮改动」、做核对（拿摘要对盘上文件）、按检查点回退；读一轮没改文件就没有这条事件。整跑的清单仍经 `evidence.changesSoFar()` 和 `settle()`。

## 当前问题与证据

- [evidence.md](../product/requirements/modules/observability/evidence.md) 标应有：「这一轮实际改了哪些文件，给出可核对的摘要，不靠模型口头汇报。」
- 现役证据账只在收口时整体核一次（`settle`），中途 App 看不到「这一轮改了什么」；模型的口头汇报是唯一的实时来源，而那正是这一册明写不学的。

## 调用链与写主人

```text
write / edit 工具 → 工作区回执 → evidence.noteChange(receipt)
循环：一轮的工具批次跑完 → guards.turnChanges()（账上这一轮新记的）→ run.emit({ type: "turn-changes", turn, changes })
```

- 账归 `observability/core/evidence.ts`（投影，只引用真实回执；每条带 `digest`）；「一轮」的边界归循环；事件进 Session 事件账，重启后回放得出。

## 四层

- **硬边界：** 只引用回执，不引用模型文本；不改执行账；标记里没有正文。
- **可替换：** 无。
- **App 可配：** 无。
- **用户可调：** 无。

## 包含

- `ChangeEvidence.digest`；`EvidenceLedger.changesSoFar()` / `takeTurnChanges()`；循环 `guards.turnChanges`；事件 `turn-changes { turn, changes }`；装配根接线；分册、队列、切片索引。

## 不包含

- 移动 / 删除（闭集里没有这两个模型工具）；命令回执的 Turn 级汇总（`checksSoFar` 已有）。

## 允许修改路径

`packages/sdk/src/observability/core/evidence.ts`、`agent/core/loop.ts`、`model/core/types.ts`、`composition/core/runtime.ts`；测试 `packages/sdk/test/evidence-turn-changes.test.ts`、`evidence-turn-changes.live.test.ts`；文档 `docs/product/requirements/modules/observability/evidence.md`、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：写两个文件的那一轮发一条带两项的 `turn-changes`；只读的那一轮不发；摘要和盘上文件一致。
- 失败：无新失败路径。
- 取消：半途取消的那一轮不发（回执仍在账上，`changesSoFar` 读得到）。
- 恢复：事件在 Session 账上，`replay` 得出。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/evidence-turn-changes.test.ts packages/sdk/test/evidence-turn-changes.live.test.ts packages/sdk/test/evidence.test.ts packages/sdk/test/evidence-wiring.live.test.ts`。
2. 真实 Node Host：真文件写两个，事件里的摘要等于盘上文件的 SHA-256。
3. 变异：游标不前进（重复报）、丢摘要、循环不发，对应用例变红。

## 落地记录

- 代码：`ChangeEvidence.digest`（来自写入回执）、`EvidenceLedger.changesSoFar()` / `takeTurnChanges()`（取走即清游标）；循环在每一轮工具批次跑完时取一次、发 `turn-changes { turn, changes }`（只读轮不发）；装配根接 `guards.turnChanges`；事件进 Session 事件账。
- 证据：`evidence-turn-changes.test.ts` 2 条（游标语义与整跑清单；经循环：写两个的一轮一条带两项、只读轮不发、edit 再发一条、回放得出）；`evidence-turn-changes.live.test.ts` 1 条真实 Node Host（真文件，事件里的 SHA-256 与字节数等于盘上文件）。三处变异各自敏感：游标不前进 2 红、丢摘要 3 红（含 live）、循环不发 1 红。两份旧测试钉的 `ChangeEvidence` 形状按新字段补 `digest`。
- 未跑：真实 Provider。
