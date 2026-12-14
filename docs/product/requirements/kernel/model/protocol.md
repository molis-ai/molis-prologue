# 协议适配

> 集合：运行内核 / Model 的逻辑说明
> 主人：[Model](../model.md)
> 不拥有：一次调用的流式状态机、Prompt cache、用量账、密钥库。

## 这是什么

用户选好「用哪种说话方式」。Prologue 把请求译成对方认识的形状，把流式字节变成公开事件。内置 OpenAI Chat Completions 兼容、Anthropic Messages 兼容和 OpenAI Responses。常见兼容服务走 OpenAI 兼容这一条，不单独当成第三套协议。

例如用户填了 OpenAI 兼容地址和模型名。字一个个出来。协议由用户明确选择；失败时不会偷偷改成 Anthropic 再试一次。

## 谁可以写

协议由用户选择，写进当次解析回执。适配器只翻译当前公开事件真正用到的语义：文本增量、工具请求、用量、停止原因、错误。中间件可以包模型，不能代替 Host 网络策略。工具 `execute` 若出现在适配器里，只说明谁去干活。

## 状态与转换

1. **选定协议。** 不自动探测。
2. **翻译请求。** 对方特有、无法安全表达的字段明确不支持，不塞进无约束元数据。
3. **解析流。** 变成公开事件。适配器外部会话句柄不穿透到 App。
4. **换模型。** 旧推理过程元数据不得当成新协议的原生续跑。
5. **不做。** 第一版不做实时音频、视频或语音通话；收到就明确不支持。

## 正常、失败、取消、恢复

- 正常：选定协议下公开事件能对上文本、工具、停止原因。
- 失败：协议不对、特有语义无法安全表达还想发出。dispatch 前失败。
- 取消：见一次调用。
- 恢复：不靠「换一种协议再发一次」冒充恢复。

## 对照旧版与参考

- 旧版版本化 Provider Adapter；DeepSeek 等走 OpenAI 兼容 dialect，不按品牌猜。
- Pi `pi-ai` 统一多 Provider。学协议与循环分开。不学自动探测，也不学失败后偷偷换格式。
- Vercel AI：provider registry、流是一等公民。学登记与流。不学把 execute 当安全门。

## 怎样才算这块可用

请求体由目标端点按协议接收或拒绝。SDK 负责能力检查、上下文窗口与 token 预算，Host 负责本机网络授权。

同一套用户配置能分别用两种协议打通真实流式调用。失败时不偷偷换格式。

## 流事件的形状

两条协议**发出来的事件形状必须一样**——不然换协议就等于换语义。

1. **推理和正文分开。** 对方回的推理走 `reasoning-delta`。把它拼进 `text-delta` 等于让「模型说了什么」和「模型想了什么」再也分不开。**没有推理就是没有**，不造一段假的。
2. **认不出来的帧发 `unknown`**，带有界元数据（512 字节）。既不当成功（那会把没读懂的东西算进结果），也不默默扔掉（那会让人查不出流里来过什么）。认识的控制帧无声吞掉，否则每次调用都刷一堆噪音。
3. **终态带停止原因。** 对方没报就是 `unknown`——**不默认成 `end`**。
4. **拒答和内容过滤是失败，不是完成。** 发成 `completed` 等于让调用方以为拿到了答案，而对方明说它没有回答。稳定码是 `MODEL_REFUSED`。
5. **一帧里有几样就读几样。** 一帧可以**同时**带内容和 `finish_reason`，也可以同时带内容和 `tool_calls`——MiniMax 的 OpenAI 兼容端点就把 `</think>` 那一截正文和第一个工具请求放在同一帧里。读完一样就跳过的话，被吞掉的是一次工具请求，而调用方看到的是「模型什么也没做就完成了」：一整个 Agent 回合凭空消失，没有任何地方报错。**这一条只对 OpenAI 兼容那侧成立**：Anthropic 那侧帧种类写在 `type` 上，一帧只可能是一样，在那边改成无条件读一遍观察不到差别，就不改。
6. **正文里的 `<think>` 要拆出来。** 有的服务不走 `reasoning_content` 字段，而把推理包在 `<think>…</think>` 里塞进正文（MiniMax 的 OpenAI 兼容端点就是）。原样透传的话第 1 条就落空了——一段只想了没答的回合，看起来像答了一大段。**只认开头那一个**（前导空白、换行跳过再判）：正文中间的 `<think>` 按字面算，一个在讲 HTML 的回答里出现这几个字是正常的。标签**会被切在两帧之间**，两头都要留手；攒着没判完的在流末尾要发出去，扣着不发等于把内容吃掉。
7. **对方执行的工具：明确不支持。** 有的服务把搜索、代码解释器放在自己服务器上跑。这一条不学：那些工具绕开了 Host 那道出网门和这边的用量账，模型看到的「结果」没有经过任何一道本机的门。两条内置 adapter 都**不产出**「对方已执行」这种工具调用；对方回的服务端工具块按认不出的帧发 `unknown`，不当成功、不当本机要执行的调用。要搜索走 [网页搜索](../../modules/source/web-search.md)，它过的是同一道门。

## 怎样才算这块可用（补充）

原有那几条之外：两条协议上**推理与正文分开发**（含从正文里拆出 `<think>`）、**一帧带几样就读几样**、认不出的帧发 `unknown` 且有界、终态带停止原因且没报时是 `unknown`、**拒答与内容过滤是 `failed` 而不是 `completed`**。

## Tool identity across protocols

Provider-compatible names are translated only at the selected protocol boundary. Public tool identities and persisted history remain canonical. Translated declarations, historical calls and decoded responses must agree within one request, without collisions or broader tool permissions. An App-supplied protocol adapter owns its own wire naming.

## 同目标原生响应续接

支持思考续接的协议须保留已结束响应的 thinking/text/tool_use 原生块顺序与签名，经 Model 窄口用于同一 Run 的后续工具轮次；不得通过普通正文或 unknown 事件搬运签名。换目标时旧思考不作为新协议原生内容。该需求与公开 reasoning-delta 呈现分开，跨 Run 不声称恢复未保存的签名。

## 附件顺序与无前缀碰撞占位串

一次调用携带多张图片或附件时，`openai-compatible` 与 `anthropic-compatible` 请求体适配器必须保持调用方给定的原始顺序，按序一次性置于对应用户消息正文之前（不得逐张前置导致整组倒序）。附件占位串使用带终止分隔符的无前缀碰撞格式（`PROLOGUE-ATTACHMENT-<nonce>-<index>-END`），确保一次调用携带 11 张及以上附件时序号互不为前缀；Host 拼接替换前仍校验每个占位串恰好出现一次，重复或缺失即以 `MODEL_NETWORK_FAILED` 在出网前拒发、零字节出网。

工具名还原**一条到了就翻**：名字能还原成规范名（本次声明的、历史里出现过的、只列了名字的），这一条立刻按规范名发出（循环因此能让不改世界的读在流还没结束时就开跑）；还原不了的照原名发出。**这里不拦**（2026-11-29，113-7 `HP-03`）：这一次请求摆没摆出这个名字由 [Agent 循环](../../engines/agent/loop.md) 判，不在的只回一条失败的工具结果，同一批里合法的照跑。单次 Model 调用把模型点的名字原样交给调用方。

### Responses 与同轮压缩

显式选择 [Responses](https://developers.openai.com/api/reference/resources/responses/streaming-events)。完整的 function_call 按 call_id 配对，截断、缺终态、拒答、取消不交给执行器。输出文本、推理摘要、用量分别传递，密文不进入事件和跨跑历史。App 可按[服务端压缩](https://developers.openai.com/api/docs/guides/compaction)能力设置阈值，复用一次请求并带回加密状态。没有开启就不请求压缩，不能以服务端摘要代替本地回执或授权真值。

兼容协议可显式声明本次目标要求[工具轮推理回传](https://api-docs.deepseek.com/guides/thinking_mode/)。以 App 选定的协议、端点、模型与凭据为准。只对该目标在完整工具轮后回传，原始协议字段不进展示、会话历史与日志，切出后不再恢复旧状态。

### 工具参数流

内置流适配器在已知工具名时发 tool-generation。每次模型调用内以 index 关联，拿到 callId 后一并给出，bytes 按 UTF-8 计。started、receiving 只报告所知事实，ready 仅表示参数完成。discarded 终结未完成的预览。目标预览只在结构可用时取脱敏文件名或程序名，不带目录或命令参数。截断和损坏不能以空对象替代，正常空参数保持可用。仅 tool-call 进入原工具链。

工具参数跨帧组装不再另设固定总字符数。协议终止与帧结构检查仍生效。多行同块和一行跨多块语义一致，只缓冲未闭合行，不从单次网络块大小推测协议有效性。命令预览取 executable 等已确认的程序名，独立的 argv 只含参数，不能据此猜测程序。
