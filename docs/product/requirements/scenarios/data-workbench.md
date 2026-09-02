# 数据工作台

> 集合：纵向场景
> 模板：场景

## 文档身份

- 拥有：产品数据面板和 Agent 共用同一数据源查询，默认只读，改写要审批。
- 不拥有：DataSource、Resource 的定义。
- 组合：DataSource、Resource、Tool、副作用与策略、AppData。

## 用户完成后能看到什么

数据面板能看结构、跑有界查询、看到行集。Agent 若被允许，读的是同一份结果，而不是另连一次库。改数据必须预览和批准。界面握不到数据库游标。

## 怎样把横向能力串起来

1. App 登记驱动和不透明密钥，见 [DataSource](../modules/data-source.md)。
2. 查看结构、参数化只读查询，行集流进 [Resource](../kernel/resource.md)。
3. 面板读产品投影，可落在 [AppData](../modules/app-data.md)。
4. Agent 经 [Tool](../modules/tool.md) 消费同一资源。
5. 改写走 [副作用与策略](../kernel/effect-policy.md)。

库描述和结果都是不可信数据，进 [Context](../kernel/context.md) 时不得当指令。

## 只有这个场景才有的约束

- 面板与 Agent 必须共用同一查询结果资源，禁止各查各的还当成同一快照。
- 未通过结构漂移、取消、超时验收前，不得宣称产品数据适配已就绪。

## 本场景不拥有什么

不实现具体数据库驱动，不拥有 Data 页面。

## 怎样验收

一次只读查询同时出现在面板和 Agent 上下文。改写确认前执行次数为零。取消和部分流有确定表现。结构变了失败。
