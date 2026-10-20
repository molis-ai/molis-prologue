# 一次调用带几张图，模型看到的顺序就是给的顺序

> 状态：工程通过（2026-10-20）。不进队列：消费 App（Molis Work）把模型原图上限提到 50、给「50 张图依次送到」写测试时查出，模型收到的图整组倒了过来；这是 [`resource-lineage.md`](./resource-lineage.md) 里两个请求体适配器的缺陷，[`attachment-placeholder-prefix.md`](./attachment-placeholder-prefix.md) 修好多图发得出去之后才看得见。

## 完成后能做什么

- 一次模型调用带几张图，请求体里的图按绑定时给的顺序排在正文前面：第 1 张在最前。OpenAI 兼容与 Anthropic 兼容两种请求体一样。11、21、50 张都实测过（单元测试两种协议；真实 Node Host、真实 HTTP 走 OpenAI 兼容）。
- 「第 3 张图里写了什么」「按顺序比较这几页」这类提问，模型看到的序号和调用方给的一致。

## 当前问题与证据

- 两个适配器（`model/plugin/openai-compatible.ts`、`model/plugin/anthropic-compatible.ts`）把图写进最后一条用户消息时，逐张 `blocks.unshift(…)`：每张都插到最前面，所以最后一张排第一，整组倒序。
- 只有一张图时看不出来；以前带 11 张起整次拒发（占位串互为开头），2 到 10 张的调用一直是倒序送出的，没有测试看顺序。
- 实测：本切片给两份现有测试加的顺序断言，改之前 11、21、50 张全部失败，位置正好倒过来（例如 11 张时第 1 张的 base64 在体里第 947 字节，第 11 张在第 127 字节）；改之后全部通过。两条拒绝测试改前改后都通过。
- 消费 App 的影响：Molis Work 的「一个文件夹里的 50 张原图一次调用，每张恰好送到一次、顺序不变」测试在换上 `-END` 那一版包后断在顺序上。Molis 自己按给定顺序传附件，没有在自己那边补反序。

## 调用链与写主人

```text
startRun / Agent 一轮 → bindAttachments(bindings, nonce)     ← 顺序由 bindings 定，wire 与之一一对应
                      → adapter 把每张图写成一块，排在最后一条用户消息的正文前面   ← 这一刀改的地方
                      → Host 派出前 spliceAttachments（按占位串换内容，不动顺序）
```

- 顺序只在适配器这一步定。改法：先按 `input.attachments` 的顺序把所有图块映射好，一次插到正文前面（`blocks.unshift(...images)`），不再逐张插。
- 走 `input.attachments` 的入口只有两个：单次调用（`session/core/run.ts`）和 Agent 循环开头的附件（`recipe.start.attachments`，`agent/core/loop-model-call.ts`）。后者走同一个适配器入口，顺序跟着改对；Agent 循环带多张附件未单独实测。每一步的窗口图各挂在自己那条工具结果上（`historyToWire`），按历史顺序排，原来就不倒，不受这一刀影响。
- 运行时里没有别处为了抵消倒序而先把附件倒一遍（查过 `agent/core/loop-model-call.ts`、`composition/core/*` 与 Host 的替换），所以只改适配器。

## 四层

- **硬边界：** 不变：占位串、Host 要求恰好一处、内容不进域代码。
- **可替换 / App 可配 / 用户可调：** 无。图排在正文前面这一点不变，只是图与图之间的先后改对。

## 包含

- `packages/sdk/src/model/plugin/openai-compatible.ts`、`packages/sdk/src/model/plugin/anthropic-compatible.ts`：所有图块一次插到正文前面，注释写明为什么。
- 测试（都是给现有测试加断言，不新增文件）：
  - `packages/sdk/test/attachment-placeholders.test.ts`：11、21、50 张各两种协议，换完之后第 i 张图的 base64 在体里的位置严格早于第 i+1 张。
  - `packages/sdk/test/attachment-placeholders.live.test.ts`：公开入口、真实 Node Host、本机 HTTP 模型。11、21、50 张原图一次调用，模型收到的最后一条消息里 `image_url` 块的 URL 依次等于第 1 张到第 n 张。
- 文档：本文件、[`resource-lineage.md`](./resource-lineage.md) 讲占位串那一段补一句、切片索引。

## 不包含

- 图与正文的相对位置（图在前、正文在后）不改。
- 历史消息里的图（压缩、回放）不在这一刀里看：它们不走 `input.attachments`。

## 对调用方的影响

- 带两张以上图的调用，模型收到的顺序从倒序变成给定的顺序。以前依赖倒序的调用方（目前没有找到）要跟着改；模型输出里按「第几张」说话的结果会变，这正是要修的。
- 公开 API、请求体形状、占位串都不变。不改版本号。

## 允许修改路径

- 源码：`packages/sdk/src/model/plugin/{openai-compatible,anthropic-compatible}.ts`。
- 测试：`packages/sdk/test/attachment-placeholders.test.ts`、`packages/sdk/test/attachment-placeholders.live.test.ts`。
- 文档：`docs/slices/{README,attachment-order,resource-lineage}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：几张图都按给定顺序排在正文前面，整次派出。
- 失败、取消、恢复：不变，无新增状态。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；`pnpm build`。
2. 改之前跑两份测试：11、21、50 张的 9 条全部断在顺序上（见上「当前问题与证据」）；改之后全部通过。
3. 相关的现有测试：`prompt-cache-breakpoint.test.ts`、`s1-openai-compatible.test.ts`、`s1-anthropic-compatible.test.ts`、`desktop-act-image.test.ts`、`resource-lineage.live.test.ts`、`host-headless.live.test.ts` 通过。
