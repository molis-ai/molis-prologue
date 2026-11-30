# 协议适配

> 集合：运行内核 / Model 的逻辑说明
> 主人：[Model](../model.md)
> 不拥有：一次调用的流式状态机、Prompt cache、用量账、密钥库。

## 这是什么

用户选好「用哪种说话方式」。Prologue 把请求译成对方认识的形状，把流式字节变成公开事件。至少支持 OpenAI 兼容与 Anthropic 兼容。常见兼容服务走 OpenAI 兼容这一条，不单独当成第三套协议。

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

**请求体上限是域规则，不是 Host 强制。** 它在发出前于 `prepareWire` 拦（出网次数为零），**两侧 Host 都不复核**——一个过大的体积不提权、不越界，它只是浪费带宽和钱，所以不进 Host 那道最终强制。**这一点要写明**：否则下一个人会以为 Host 也在兜着，或者反过来以为这里的检查可以省。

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

Provider-compatible names are translated only at the selected protocol boundary. Public tool identities and persisted history remain canonical. Translated declarations, historical calls and decoded responses must agree within one request, without collisions or broader tool permissions. An App-supplied protocol adapter owns its own wire naming. The current consumer repair is specified in [the implementation contract](../../../../slices/mcp-model-wire.md).

## 同目标原生响应续接

支持思考续接的协议须保留已结束响应的 thinking/text/tool_use 原生块顺序与签名，经 Model 窄口用于同一 Run 的后续工具轮次；不得通过普通正文或 unknown 事件搬运签名。换目标时旧思考不作为新协议原生内容。该需求与公开 reasoning-delta 呈现分开，跨 Run 不声称恢复未保存的签名。见 [补充合同](../../../../slices/model-native-continuation.md)。

工具名还原**一条到了就核**：名字能还原成本次声明的规范名，这一条立刻按规范名发出（循环因此能让不改世界的读在流还没结束时就开跑）；碰到第一条还原不了的，整批以 `MODEL_TOOL_NOT_DECLARED` 拒绝，之后这一批的调用和 `completed` 都不再发，与其他 `MODEL_RESPONSE_INVALID` 区分。它保证的是**该批没有一笔改世界的调用进入执行**：拒绝之前已发出的那几条由 Agent 循环补占位、不进历史；不改世界的读可能已经开跑，结果丢弃。安全错误不包含原始名或参数。单次 Model 调用仍失败；Agent 是否在后续轮次请求纠正由 [Agent 循环](../../engines/agent/loop.md) 决定。
