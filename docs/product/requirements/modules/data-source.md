# DataSource

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：App 提供的数据源驱动合同。状态机在下面各逻辑说明里。
- 不拥有：具体数据库驱动、产品 Data 页面。
- 依赖：Host 密钥、Resource、副作用链、Tool。
- 被谁组合：数据工作台。

## 这是什么

登记驱动、只写密钥、查看有界结构、参数化只读查询、改写走副作用链。

## 逻辑说明

- [查看结构](./data-source/inspect.md)
- [只读查询](./data-source/query.md)
- [数据源改写](./data-source/mutate.md)

## 不拥有

AppData、资料源索引。

## 依赖哪些其他模块

Host、Resource、副作用与策略、Tool、AppData。

## 同名但不是本模块的概念

AppData 不是外部数据库。
