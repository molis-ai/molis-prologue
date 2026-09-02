# app-data

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/app-data/`](../../../../docs/product/requirements/modules/app-data.md)
> 进入队列：第 12 段

## 唯一职责

消费 App 自己的业务表：集合读写、敏感正文的头与加密体、集合升级。

## 不拥有

JS 看不到 SQL 或真实路径。不拥有 Session 事件账。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 12 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 `app-data` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **集合是登记册上的一类表。** 字段 schema、数据分级（metadata / secure_content / mixed）、迁移链、体积上限、隔离策略。集合本身也有状态：刚登记、要迁移、就绪、带隔离、失败、清空中、已清空、对不上账。
- **记录只有三种活法。** live、tombstone、quarantined。增删改带幂等键和期望版本。元数据在记录信封里；**敏感正文只挂 secure-content 引用，密文由 Host 落盘，JS 读不回**。
- **一批一起交，中途崩了能对账。** batch 走 Host 原子提交，recovery tracker 记住做到哪，重启后能继续或诚实失败。
- **schema 变了要迁，迁不动就隔离。** quarantine-policy 二选一：allow_healthy_records 或 fail_collection。compatibility 在集合不匹配时拦住写入。
- **搬得出、修得了。** portability 负责导出导入，repair 修损坏信封。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
