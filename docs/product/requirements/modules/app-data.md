# AppData

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：App 自己定义的类型化数据集合。状态机在下面各逻辑说明里。
- 不拥有：产品对象的业务含义、裸数据库、Session 执行状态。
- 依赖：Host 存储与加密。
- 被谁组合：有限函数、工作台。

## 这是什么

让 App 把自有对象安全存下来，而不把那些对象教给 Prologue。

## 逻辑说明

- [集合读写](./app-data/collection.md)
- [头与加密体](./app-data/secure.md)
- [集合升级](./app-data/migrate.md)
- [导出与导入](./app-data/portability.md)：不迁密钥，不迁授权根

## 不拥有

Session/Run、Memory、Resource 本体。

## 依赖哪些其他模块

Host、Runtime。

## 同名但不是本模块的概念

产品对象含义归 App。
