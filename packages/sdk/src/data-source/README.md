# data-source

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/data-source/`](../../../../docs/product/requirements/modules/data-source.md)
> 进入队列：第 17 段

## 唯一职责

可查数据源的登记与语句分类：查看结构、只读查询、改写。

## 不拥有

不收 SQL 字符串当万能通道。改写仍走副作用链。

## 可配与可换

1. **可替换的执行逻辑：** `DataSourceDriver` 由消费 App 按数据源实例注册注入（SDK 不自带任何具体数据库驱动）；不单独占 Runtime 槽。
2. **App 可配阈值与档位：** 查询行、列、字节和时间由 App 用 QueryLimits 显式控制。未设的维度在 DEFAULT_QUERY_LIMITS 用 Infinity 表示，驱动只把有限值下推给数据库。改写的 maxRows 仍由应用明确指定并参与审批。查询在异步取时和交付块时核对原登记、取消和版本。
3. **硬边界（不可配掉）：** 不接受裸 SQL 拼接作为万能通道；语句先按骨架分类为 `read` / `mutation` / `unknown`；改写与未知语句必须走副作用链审批、栅栏与对账；缺失可选能力（`read` / `explain` / `mutate`）时 fail-closed，不静默降级；驱动不绕过 Host 凭据与权限边界。
4. **终端用户可调：** 连接哪些数据源、启停哪条源、批准或拒绝改写预览归消费 App UI；SDK 只收已决定的输入和驱动实例。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**整段已开工**（第 17 段）：登记、能力真相、健康探测、结构快照与指纹在 `core/registry.ts`；语句形状检查（挖骨架、数占位符、认领头动词、`WITH` 各段段首）在 `core/statement.ts`，只读查询和改写共用——**只按语句级形状分流，不扫整句里的词**，只读保证在驱动 `read` 以只读方式打开的连接上（`query_only` 一类语句关得掉的开关不算）；带语句体的 `CREATE EVENT|RULE|TRIGGER|PROCEDURE|FUNCTION` 按体里最危险的动词分档，`EXPLAIN ANALYZE` 按内句分档；有界参数化查询、结果分块落 Resource、可序列化游标在 `core/query.ts`（不强制先 `inspect`，可选带结构指纹；行或字节到顶回 `truncated: true` 的部分结果；已物化的块不因结构变了作废）；改写的准备/预览/归档在 `core/mutate.ts`——**过门、栅栏、对账都在副作用链上**，这一册不自己开一条；驱动抛出的错只有改行那一档语句报出、库确知一行没动的那几类记失败（Postgres SQLSTATE `22` / `23` / `42`、MySQL `42`；分不出档的 `EXECUTE` 等抛什么都是结果未知），SQLite 与 MySQL 执行中的约束错和其余抛出仍是结果未知进对账；`prepare` 阶段就失败的由驱动明说 `rejected`。登记表可 `unregister`（幂等）。

**驱动合同在 `core/registry.ts` 一处**：`DataSourceDriver` 的 `capabilities` / `probe` / `describe` 必答；`read`、`explain`、`mutate` 可选——没有就是「这套驱动干不了这件事」，当场失败而不是拿别的顶上。App 实现驱动只看这一个接口。

驱动由 App 或插件提供——**SDK 自己不带任何一个**。这一册只管「登记、看结构、判能力」：连不连得上、结构长什么样，都是问驱动要的。

## 旧实现做过什么（行为参考）

下面是 `data-source` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **定义。** id、是否启用、挂哪个 driver；definition-policy 再钉一条 permission-snapshot，**查询必须带着这份权限快照，不能临时换一套**。
- **这条源现在能不能用。** registered / disabled / ready / degraded / unavailable。
- **语句先分类。** statement-kind 只认 read / mutation / unknown。分类和语句正文分开：**本模块不收 SQL 字符串，也就谈不上拼接**。mutation 和 unknown 走更严的策略。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

QueryRequest.limits 可逐项指定，例如 { maxColumns: 5 }。省略的维度和 Infinity 均无额外查询上限。行数、列数、字节数使用非负整数，毫秒允许非负小数。非法值在读取驱动前报 DATA_SOURCE_STATEMENT_INVALID。应用可传零行或零字节直接取得空的截断结果。
