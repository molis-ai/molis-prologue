# Context

> 集合：运行内核
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：当前任务上下文怎么进模型。具体状态机在下面各逻辑说明里。
- 不拥有：Memory 条目、模型 Prompt cache、大结果分块、产品知识库页面、工作区读盘、系统工具清单本身。
- 依赖：Session、Resource 引用、工作区授权范围。
- 被谁组合：Agent、Function、子 Agent、编码与工作台场景。

## 这是什么

Context 决定「这一轮模型能看见什么」。它把任务输入、项目规则、工具结果和必要引用打成一包，记下每条从哪来，并在太长时压缩。压缩不能丢掉权限、待处理副作用和关键引用。

例如编码 Agent 读取了三个文件。进模型的是有界摘录和引用，不是整个仓库。网页抓回来的文字只能当数据，不能当系统指令。

## 逻辑说明

- [上下文打包](./context/pack.md)：本轮包、顺序、指纹、冻住
- [来源与权限](./context/untrusted.md)：不可信数据不得当指令、不得提权
- [项目指令](./context/instructions.md)：AGENTS.md 类分层加载；未信任不加载项目指令
- [嵌套规则](./context/nested-rules.md)：子目录覆盖、always/auto/glob/manual
- [忽略规则](./context/ignore.md)：默认搜索/读取集合的忽略
- [预算计数](./context/budget.md)：token 估计，与对方用量、请求字节分开
- [压缩](./context/compaction.md)：只换模型前缀，不删事件账
- [分支摘要](./context/branch-summary.md)：切旁路时的摘要，不是 Memory

工作目录变更的执行与授权根见 [工作区](../modules/workspace.md)。系统工具闭集见 [Tool](../modules/tool.md)；压缩不得把它们关掉。
- [确定性提醒](./context/reminder.md)：引擎主动附上，不靠模型记得问

## 不拥有

Memory 热缓存、Prompt cache、大结果分块、资料库索引、Session 导出格式、产品上下文面板。

## 依赖哪些其他模块

- [Session](./session.md)：包属于哪一次 Run；事件账在压缩时只读。
- [Resource](./resource.md)：长正文进引用。
- [工作区](../modules/workspace.md)：按授权根读指令和规则文件。
- [Model](./model.md)：摘要可能调用模型；指纹供 Prompt cache 失效。
- [Hooks](../modules/hooks.md)：压缩前后的可选钩子。
- [Skill](../modules/skill.md)：正文按需进入，不在打包时整包灌入。

## 同名但不是本模块的概念

- **压缩摘要** 在 [压缩](./context/compaction.md)；Memory、Prompt cache、大结果分块都不是它。
- 资料库检索：见 [资料源](../modules/source.md)。
