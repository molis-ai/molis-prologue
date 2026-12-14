# 资料源

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：吃进来、切开、编索引、搜得到、引用时对得上版本。状态机在下面各逻辑说明里。
- 不拥有：App 的 Source 产品对象、Memory 条目。
- 依赖：Host、Resource、Context。
- 被谁组合：工作台、研究。

## 这是什么

产品里叫 Source 的条目仍归 App。SDK 只拥有精确版本、受控内容、索引和引用回执。

## 逻辑说明

- [资料摄入](./source/ingest.md)
- [索引](./source/index.md)
- [搜索与引用](./source/search.md)
- [按提示抽取](./source/extract.md)：小模型抽答案，不把整页塞给主模型
- [网页搜索](./source/web-search.md)：按关键词搜索公开网页的独立 adapter，统一走 Host 出网门

## 不拥有

App Source 对象、Memory、一次性网页抓取工具。

## 依赖哪些其他模块

工作区或 Host、Resource、Context、Artifact。

## 同名但不是本模块的概念

网页抓取工具 ≠ 可检索资料版本。以后定时拉取走本机队列，不在本模块另建闹钟。
