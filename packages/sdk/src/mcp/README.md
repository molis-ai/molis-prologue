# mcp

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/mcp/`](../../../../docs/product/requirements/modules/mcp.md)
> 进入队列：第 14 段

## 唯一职责

把 MCP 服务器收成外部工具源：连接与调用。

## 不拥有

调用仍走副作用链，默认不自动放行。配置里不留明文 token。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 14 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 `mcp` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **服务器配置。** 名字、是否启用、server-limits（消息/schema 大小、超时）、工具默认策略。**默认只能 ask 或 deny，没有 autoAllow。**
- **怎么连。** transport-kind：stdio、http、process-local。process-local 只挂 attachment，**不把可执行文件路径写进合同**。
- **连接状态。** configured → connecting → ready / degraded / closed，乱跳边会拒绝。
- **外面来的内容默认不信任。** content-trust 把 MCP 资源和 prompt 标成 untrusted；工具快照只记能力描述，调用时还要过策略。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
