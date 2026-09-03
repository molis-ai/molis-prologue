# Slice：协议缝与旋钮闭集

> 状态：done
> 队列位置：第 4 段「一次调用」「协议适配」
> 落点：`model/core/adapter.ts`、`model/plugin/registry.ts`

## 用户结果

调用方拧的旋钮，要么真的送到线上，要么在发出前明确失败。**不存在第三种情况**——不会有「收下了但没送」，也不会有「悄悄换成默认值再发」。

悄悄丢掉一个 `temperature` 比直接失败更坏：调用方以为自己调低了随机性，而模型在按默认值跑，回执和现实对不上。

## 顺手清掉的重复

协议分支原本在 `session/core/run.ts` 和 `agent/core/loop.ts` **各写了一遍**，两个 `core/` 还都直接 import 了 `model/plugin/`。加一个协议要改两处，而且这两处会慢慢长歪。

现在：

- `ProtocolAdapter` 是接口，一个协议一份。它只管「这条线怎么走」——**要不要出网、密钥怎么注入、这次准不准发，都在它上游已经定了**，adapter 决定不了。
- `BUILT_IN_ADAPTERS` 在 `model/plugin/registry.ts`。
- 装配根 `composition/core/runtime.ts` 建一次注册表，往下注入。Session、Run、Agent 循环**都不认识具体协议名**。
- 加一个协议 = 往数组里加一份 adapter。这三个文件一行都不用改。

顺带把 `model/core/index.ts` 里 core 反向 re-export plugin 的那段去掉了。

## 旋钮为什么是闭集

`ModelKnob` 只有四个：`temperature`、`maxOutputTokens`、`toolChoice`、`parallelToolCalls`。adapter **只能声明支持其中哪几个**，不能自造一个新旋钮塞进请求体。想加旋钮就得先改闭集，改闭集就会被两个 adapter 的声明和这份文档一起看见。

`parallelToolCalls` 不在 anthropic 线的支持名单里——那个协议没有对应字段，声明支持就等于收下之后什么也不做。

## 证据

**9 条**（`test/model-params.test.ts`）：anthropic 线收到 `parallelToolCalls` 时**连 Run 都没建**且 `prepareCount` 为 0（不留一条「失败的尝试」让人以为发生过什么），错误说得出是哪个旋钮；同一个旋钮在 openai 线上被接受且 `temperature` / `max_tokens` 真的出现在请求体里；anthropic 线支持的旋钮同样写进体；**没拧的旋钮不出现在体里**（「没给」不是「给了个默认值」）；两份实现抢同一协议名就失败（取到哪份不能看装配顺序）；没装配的协议名失败且不回落；体积超限在发出前失败；**核旋钮排在组体之前**——不支持时连体都不组。

**真实两协议**（`test/s2-readonly-agent.live.test.ts`）：同一套凭证、工具、模式、消息，只换 `protocol` 和 `endpoint`，MiniMax 的 anthropic-compatible 与 openai-compatible 各完成一次真实流式调用并答对夹具里的 token。

## 验证

`vitest`：34 文件 350 通过。`tsc`：0 error。
