# `@prologue/sdk`

FlyLeaf 和其他 App 要嵌入的那一份 TypeScript 引擎。创建 Runtime、开会话、调模型、跑 Agent 和工具，都从这里进。

它规定合同和状态机，但不自己保管 API Key，不自己发 HTTP，不自己读写磁盘。这些事交给 Host。App 只走公开入口，不 deep import。

## 这个包管什么

对照旧实现，职责大致是：

- **Runtime**：一次装配出来的引擎实例。绑死一个 App 身份和一次 Host 握手。
- **Session / Run**：连续对话范围，以及一次请求到终态。
- **Model**：按用户指定的协议、endpoint、model 调用；密钥只在 Host 边界注入。
- **Agent / Tool**：在一个 Run 里读模型事件、请求工具、看结果再继续。
- **Host 的 JS 桥**：把命令交给桌面 Host，拿回执，不把 secret 带回 JS。

旧代码里还有 Character、Memory、Skill、MCP、AppData 等模块。那些不是当前主链，有真实用户路径需要时再写。

## 现在

包已建好，源码还是空的。下一步按 `GOAL.md` 的 S1：先让 FlyLeaf 能开始 Session，看到真实模型流式输出，能取消，能看懂失败。Mock 不算完成。

## 不做什么

不提供产品 UI。不拥有 FlyLeaf 的项目、任务和按钮状态。不在 JavaScript 里保存或读回 API Key。
