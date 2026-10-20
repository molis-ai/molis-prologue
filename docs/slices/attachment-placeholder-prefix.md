# 一次调用带 11 张以上的图也发得出去：附件占位串互不为开头

> 状态：工程通过（2026-10-20）。不进队列：消费 App（Molis Work）把模型原图上限从 30 往上提时，查出一次调用带第 11 张图起就整次拒发；这是 [`resource-lineage.md`](./resource-lineage.md) 里「占位串恰好出现一次」那一道的缺陷。

## 完成后能做什么

- 一次模型调用带多少张原图，每张的占位串在请求体里都恰好出现一次，Host 每张换一次，整次照常派出。11、21、50 张都实测过（真实 Node Host、真实 HTTP）。
- Agent 循环里每一步的窗口图走同一个绑定函数（`bindAttachments`），占位串同样带 `-END`；历史里超过 10 张窗口图的 Agent 循环未单独实测。
- 真的重复（正文里抄了一遍占位串）或缺了一个时，照旧整次不发，一个字节都不出网。

## 当前问题与证据

- 占位串写成 `PROLOGUE-ATTACHMENT-<随机段>-<序号>`（`resource/core/bind.ts`），序号不定宽、后面没有别的字。所以 `…-1` 是 `…-10` 到 `…-19` 的开头，`…-2` 是 `…-20` 到 `…-29` 的开头，依此类推。
- Host 替换前数每个占位串在体里出现几处（`host/plugin/node-intake.ts` 的 `spliceAttachments`，`text.split(placeholder).length - 1`），不是一处就以 `MODEL_NETWORK_FAILED`（`An attachment placeholder appeared more than once in the request body; nothing was sent.`）拒发。
- 带 11 张时，第 2 张（序号 1）的占位串数出两处，整次调用失败，模型一个请求都收不到。实测：本切片的两份测试在改之前，11、21、50 张全部失败（单元测试断在「一个占位串是另一个的一段」，真实 Host 测试断在调用以 `MODEL_NETWORK_FAILED` 结束；两条拒绝测试改前改后都通过）。
- 消费 App 的影响：Molis Work 现在把一次调用的原图上限定在 30，11 到 30 张的调用全部失败；它要把上限提到 50，先要这一刀。

## 调用链与写主人

```text
startRun / Agent 一轮 → bindAttachments(bindings, nonce)            ← 占位串在这里生成（唯一一处）
                      → adapter 把占位串写进请求体（OpenAI：data:<类型>;base64,<占位串>；Anthropic：source.data）
                      → Host 派出前 spliceAttachments：每个占位串恰好一处 → 换成 base64；否则整次不发
```

- 占位串的写法只在 `bindAttachments` 一处，改成 `PROLOGUE-ATTACHMENT-<随机段>-<序号>-END`。结尾的 `-END` 让任何一个占位串都不是另一个的一段：要是 `…-i-END` 出现在 `…-j-END` 里，两者都从 `PROLOGUE-ATTACHMENT-` 开头、随机段相同，序号之后紧跟的都是 `-`，所以 `i` 与 `j` 的数字一位不差。
- 为什么用结尾符，不用定宽序号：定宽（例如补成 4 位）有张数上限，超了又会撞；结尾符没有。随机段是 base36（没有 `-`），base64 内容里也没有 `-`，所以换进去的内容造不出占位串。
- Host 那一道（恰好一处）不变，Tauri Host 没有附件替换，不涉及。

## 四层

- **硬边界：** 不变：占位串每次调用随机、Host 要求恰好一处、内容不进域代码。修掉的是这一道把合法的多图调用误判为重复。
- **可替换 / App 可配 / 用户可调：** 无。一批吸入最多几份（`resource.intake.maxItemsPerBatch`，默认 30）本来就由 App 配，和这一刀无关。

## 包含

- `packages/sdk/src/resource/core/bind.ts`：占位串加 `-END` 结尾，注释写明为什么。
- 测试：
  - `packages/sdk/test/attachment-placeholders.test.ts`：真的绑定、两种请求体、真的 Host 替换（`NodeIntake`）。11、21、50 张各两种协议：占位串两两不互含、体里每个恰好一处、换完没有残留、每张图的 base64 恰好一份。另两条拒绝：同一个占位串在体里出现两次照旧以 `MODEL_NETWORK_FAILED`（`appeared more than once`）拒发；少一个以 `was not found` 拒发。
  - `packages/sdk/test/attachment-placeholders.live.test.ts`：公开入口、真实 Node Host、本机 HTTP 模型。11、21、50 张原图一次调用：调用完成，模型收到一个请求，体里每张图恰好一份 `data:image/png;base64,…`，没有残留的占位串。
  - `packages/sdk/test/desktop-act-image.test.ts`：取占位串的正则跟着加 `-END`（写法变了，不是放宽）；两处手写的占位串夹具也改成现行写法 `…-nonce-0-END`。
- 文档：本文件、[`resource-lineage.md`](./resource-lineage.md) 讲占位串那一段补一句、切片索引。

## 不包含

- 一批吸入的默认上限（30）不动：App 要一批放更多，用 `config.resource.intake.maxItemsPerBatch`。
- 占位串随机段的来源（Runtime 的随机源）不在这一刀里改。

## 对调用方的影响

- 请求体里的占位串多了 `-END` 结尾，只活在一次派出之前，Host 换掉后不出网，也不进回执、事件或历史。按旧写法去匹配占位串的调用方（只有测试）要跟着改。
- 以前带 11 张以上原图的调用以 `MODEL_NETWORK_FAILED` 失败，现在照常派出（11、21、50 张实测）。Agent 历史里窗口图超过 10 张的一轮走同一个绑定函数，未单独实测。

## 允许修改路径

- 源码：`packages/sdk/src/resource/core/bind.ts`。
- 测试：`packages/sdk/test/attachment-placeholders.test.ts`、`packages/sdk/test/attachment-placeholders.live.test.ts`、`packages/sdk/test/desktop-act-image.test.ts`。
- 文档：`docs/slices/{README,attachment-placeholder-prefix,resource-lineage}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：几张图都每张恰好一处，整次派出。
- 失败：真的重复或缺了，照旧整次不发（`MODEL_NETWORK_FAILED`）。
- 取消、恢复：不变，无新增状态。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；`pnpm build`。
2. 改之前跑两份新测试：11、21、50 张全部失败（见上「当前问题与证据」）；改之后全部通过。
3. 相关的现有测试：`desktop-act-image.test.ts`、`resource-lineage.live.test.ts` 通过。
