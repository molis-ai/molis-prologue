# 单条不可信内容上限改由 App 声明（113 换包前补的一刀，用户 2026-12-03 定）

原来 `context/core/provenance.ts` 写死 `MAX_UNTRUSTED_CHARS = 20_000`：一条不可信数据（网页、注入、资料命中、召回的记忆）超过它就截断，固定文本资料（`mount.textResources`）按它切段。用户定：去掉 SDK 对这个数的约束，只提供配置，由 App 声明。

见 [来源与权限](../../product/requirements/kernel/context/untrusted.md)「不可信内容的单条上限由 App 声明」与 [context README](../../../packages/sdk/src/context/README.md)「可配与可换」。

## A. 必须改

无公开类型删除（这个常量自 #199 起就不从包里导出）。但**不声明就不截**，所以要保持原来的截法，App 得自己声明：

```ts
createRuntime({ ..., config: { context: { maxUntrustedChars: 20_000 } } })
```

## B. 行为变了

1. **没有默认值。** `config.context.maxUntrustedChars` 不给，不可信数据整条进包、固定文本资料整份一段（出处不带 `#n/total`）。窗口预算照旧管「整包放不放得下」：放不下的非必需条目照旧被省略，必需的照旧整包失败、零出网。
2. **声明了：** 超过的数据条目截到这个数，文字里留痕 `…[truncated: this content was cut at N characters, the App's limit for one untrusted item]`（原来的痕不带数）；固定文本资料按这个数切段，同原来。指令条目（开发者、项目说明、用户的话）不归它管，项目说明另有 `maxInstructionChars`。
3. **写坏的值**（不是至少 1 的数）按没给算，记一条开发期诊断（`tool-timeout-clamped`，诊断里写出收到的原值），不拒装配。**写错了就等于没设上限**：场景包也没给数时，不截——SDK 没有兜底的数。带小数的取整。`Infinity` 是明说「不截」，盖掉场景包给的数。优先级照旧：App › 场景包 › 模块默认（这里模块默认是「没有」）。
4. **不影响的：** 召回的记忆照旧由 `memory.budgetChars` 管单条大小（启动时 100–20000）；投递的信封正文照旧 16000 字以内；工具观察照旧由 `config.tool.observation` 管。

## C. 新增

- `config.context.maxUntrustedChars?: number`。
- 公开 Run 事件 `{ type: "context-truncated", source, chars, limit }`：开跑那一包里，每一条被截过、又进了包的数据条目发一条。只带来源种类、原长和上限，不带正文和出处。和别的边界事件一样存下才推（见 session README）。
- `ContextItem.cut?: { chars, limit }`（截过才有），和原来的 `truncated` 一起。

## D. 注意事项

- **Work 侧（A 线）**：创建 Runtime 时传 `config: { context: { maxUntrustedChars: AGENT_TEXT_MATERIAL_CHARS } }`，删掉对 `MAX_UNTRUSTED_CHARS` 的编译期核对（SDK 里这个常量已经不存在）。`context-truncated` 用不用由 A 线在换包 PR 里写明；本批不为它加界面。
- 运行中通过 `memory.expand` 加进来的记忆不经过这个数（它们走 `memory.budgetChars`），所以不发这个事件。
