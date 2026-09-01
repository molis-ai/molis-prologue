# hooks

在固定时机插一段自己的逻辑，比如工具调用前拦一下、会话结束做收尾。不是任意事件总线，也不是第二条副作用链。

旧代码实际在做这些事：

- **钩子定义。** id、版本、优先级、监听哪些事件、handler（callback 或 command-template）、retry-safety（pure / 按投递键幂等 / 非幂等）、可选 filter。登记状态 active / disabled / tombstoned。
- **事件很少。** 只认 PreToolUse、PostToolUse、PostToolUseFailure、SessionStart、SessionEnd、Stop、StopFailure。event-envelope 带事件引用、主体（tool / session / turn / operation 等）和截止时间；turn、iteration、run、call 是信封上越叠越具体的上下文，不是新事件类型。
- **跑完要有说法。** outcome 是 continue、block 或 rewrite 输入。receipt 记下这次调用 prepared / running / continued / blocked / failed / reconciliation_required，以及是否重放。失败策略按事件决定：是否 fail-closed、是否单独留失败回执、是否打断后面的钩子。
- **不能套娃套爆。** reentrancy 栈最多 8 层。多钩子按 order 排，不能靠注册顺序碰运气。

handler 的真正代码经 plugin 挂上。钩子不能自己另开一条写文件/发网的链，要动手还是走 Agent 的 effect。

## 现役怎么拆

- `core/`：何时能跑、失败、重入、回执规则。
- `api/`：注册、列出、拆除钩子的入口。
- `plugin/`：App 提供具体 handler，不能另建副作用链。

现役尚未实现。不从 Archive 迁回源码。
