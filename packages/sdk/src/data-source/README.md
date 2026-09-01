# data-source

把「可以查库」这件事收成一条登记定义，不是 SQL 客户端。连接串、凭证、语句正文都不许进这份合同。

旧代码实际在做这些事：

- **数据源定义。** definition-core：id、是否启用、挂哪个 data-source-driver。definition-policy 再钉一条 permission-snapshot，查询必须带着这份权限快照，不能临时换一套。
- **这条源现在能不能用。** source-state：registered / disabled / ready / degraded / unavailable。
- **语句先分类。** statement-kind 只认 read / mutation / unknown。分类和语句正文分开：这包不收 SQL 字符串，也就谈不上拼接。mutation 和 unknown 走更严的策略，不是「能登记就能写库」。

真正连库、跑参数化查询的是 driver（plugin）和 Host。这包只规定定义长什么样、语句算哪一类。

## 现役怎么拆

- `core/`：数据源定义、状态和语句分类。
- `api/`：注册数据源、发起有界查询时要遵守的入口形状。
- `plugin/`：App 提供具体 driver；查询仍走同一合同，凭证不进 JS。

现役尚未实现。不从 Archive 迁回源码。
