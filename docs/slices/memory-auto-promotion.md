# 自动记忆提炼：门闩由 App 定，模型不得自批；召回正文当外来数据，伪标记中和

> **2026-11-29 更正（`C-03`，[瘦身合同](slimming-batch-113.md)）**：伪标记中和（`neutralizeFakeMarkers`）已删除——它改写源码正文里的 `<system>` / `[diagnostics]`。数据档仍以带来源的 JSON 数据块送达、从不进 `system`，底线 #5 由包装守住，不靠改字。下文第 2 条及相关证据为历史记录。

> 状态：done（2026-09-30）。队列项：[提炼](../product/requirements/modules/memory/extract.md)「应有自动管道」与[来源与权限](../product/requirements/kernel/context/untrusted.md)由应有落地；来源是 2026-09-30 对照别家 harness 的第 14 项。

## 完成后能做什么

1. **自动晋升有门闩，门闩归 App。** `createRuntime({ memoryPromotion: { policy, version, decide } })`：提炼（仍要 `config.memory.extraction` 打开）每提出一条候选，`decide(candidate)` 答 `promote` / `hold` / `discard`。晋升走**同一个写入口**，入库那条的 `meta.approvedBy` 记的是 `{ by: "policy", policy, version }`——账上分得清是人点的还是策略放的。不给 `memoryPromotion` 就是原来的样子：候选等人。**模型没有任何工具能接受候选**（闭集里没有）；门闩炸了不影响这一跑，进审计 `memory-promotion-failed`。
2. **伪标记中和。** 数据档条目（召回的记忆、资料命中、网页、投递……）进模型前，正文里冒充系统身份、SDK 围栏、注入信封、观察标记的记号被中和（`<system>` → `‹system›`、`[system]` → `⟦system]`……），原文一字不改地留在条目上，只改送上线的那一份。一条写着 `</system>` 的记忆再也装不成系统的话。

## 当前问题与证据

- [extract.md](../product/requirements/modules/memory/extract.md) 标应有：「批量或硬门闩自动晋升；默认仍关；打开后仍不得 self-accept。」现役只有人在 `memoryInbox` 上接受。
- [untrusted.md](../product/requirements/kernel/context/untrusted.md)：数据档不得当指令。现役把数据包成 JSON 加一句声明，但正文里的 `</system>`、`<untrusted-page-content>` 之类原样进模型——它们正是 SDK 自己用来划界的记号。

## 调用链与写主人

```text
收工那一刻 extractMemory → memoryInbox.propose → 有门闩：decide → promote: memoryInbox.accept + memory.setMeta(approvedBy: policy) / discard / hold
打包：contextItem（原文、筛查）→ contextItemMessageText：数据档 → neutralizeFakeMarkers（113-7 起已删除）→ JSON 包装 → 模型
```

- 门闩类型归 `memory/core`；接线与失败审计归装配根；写入只经 `memoryInbox.accept`（同一写入口）。
- 中和（113-7 起已删除）归 `context/core/provenance.ts`，只在渲染那一层；条目上的 `text` 与筛查结果不变。

## 四层

- **硬边界：** 模型不能接受候选（无工具）；晋升记录说得出是哪个策略；不给门闩就零调用；原文不改、只改送上线的那份；指令档不中和。
- **可替换：** `memoryPromotion` 是第 2 层的实现注入（不是 `SLOT_NAMES` 里的槽）。
- **App 可配：** 门闩本身；`config.memory.extraction` 仍是开关。
- **用户可调：** 人对候选点接受归 App。

## 包含

- `MemoryPromotionLatch`；`CreateRuntimeInput.memoryPromotion`；提炼后的门闩判定与失败审计；`neutralizeFakeMarkers`（113-7 起已删除）与 `contextItemMessageText` 的接入；分册、README、队列、切片索引。

## 不包含

- 批量定时晋升（门闩按候选即时判，批量可由 App 在门闩里攒）；门闩改写正文；对工具观察正文的中和（那条路已有 `untrusted-page-content` 围栏）。

## 允许修改路径

`packages/sdk/src/memory/core/{memory,index}.ts`、`memory/api/index.ts`、`context/core/{provenance,index}.ts`、`context/api/index.ts`、`composition/core/runtime.ts`、`observability/core/audit.ts`、`src/index.ts`；测试 `packages/sdk/test/memory-auto-promotion.test.ts`、`memory-auto-promotion.live.test.ts`；文档 `docs/product/requirements/modules/memory/extract.md`、`kernel/context/untrusted.md`、`packages/sdk/src/memory/README.md`、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：门闩答 promote → 库里多一条、`approvedBy` 是策略；答 hold → 候选还在等人；答 discard → 候选没了、库里零条。
- 失败：门闩抛错 → 这一跑照常完成，候选留着，审计有一条；不给门闩 → 零调用。
- 取消 / 恢复：不变；入库的经真磁盘换 Runtime 读得回来。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/memory-auto-promotion.test.ts packages/sdk/test/memory-auto-promotion.live.test.ts packages/sdk/test/memory-extract.live.test.ts packages/sdk/test/context.test.ts packages/sdk/test/inbound-screening.test.ts`。
2. 真实 Node Host：门闩晋升后换一个 Runtime，库里那条带着策略批准。
3. 变异：去掉 approvedBy 写入、去掉中和、门闩失败不隔离，对应用例变红。

## 落地记录

- 代码：`MemoryPromotionLatch`（memory/core）；`createRuntime({ memoryPromotion })`，提炼提出候选后在装配根异步问门闩——`promote` 经 `memoryInbox.accept`（同一写入口）入库并 `setMeta(approvedBy: policy)`，`discard` 丢弃，`hold` 不动；失败进审计 `memory-promotion-failed`，不影响这一跑；`neutralizeFakeMarkers`（context/core/provenance，113-7 起已删除）在 `contextItemMessageText` 只对数据档生效。
- 证据：`memory-auto-promotion.test.ts` 9 条（中和两条：闭集标记全中和且别的字不动、原文不变且指令档不中和；门闩七条：无工具可接受、不给门闩候选等人、promote 记策略批准、hold / discard、门闩炸了审计有一条且这一跑照常、提炼关着零调用、召回记忆里的 `</system>` 到模型那儿已中和）；`memory-auto-promotion.live.test.ts` 1 条真实 Node Host（晋升后换 Runtime 读回带策略批准）。三处变异各自敏感：不记策略批准 1 红、不中和 2 红、hold 也晋升 1 红。
- 说明：默认执行者从不读记忆，召回那条用例点名了一份 `memoryPolicy.recall` 的档案；这和本项无关，是既有天花板规则。
- 未跑：真实 Provider。
