# app-data

App 自己的业务数据，不是 Agent 状态，也不是项目文件。它管「一类记录长什么样、怎么存、怎么迁、坏了怎么办」。JS 看不到 SQL，敏感正文也不进 JS。

旧代码实际在做这些事：

- **集合是登记册上的一类表。** collection 经 admin 登记：字段 schema、数据分级（metadata / secure_content / mixed）、迁移链、体积上限、隔离策略。集合自己也有状态：刚登记、要迁移、就绪、带隔离、失败、清空中、已清空、对不上账。
- **记录只有三种活法。** live、tombstone、quarantined。增删改走 create / update / delete / quarantine 命令，带幂等键和期望版本。元数据在记录信封里；敏感正文只挂 `secure-content` 引用，真正的密文由 Host 的 secure-record-commit 落盘，JS 读不回。
- **一批一起交，中途崩了能对账。** batch 走 Host 原子提交。recovery tracker 记住这次提交做到哪，重启后能继续或诚实失败，不靠猜。
- **schema 变了要迁，迁不动就隔离。** 迁移用挂在集合上的 migrator。quarantine-policy 二选一：健康记录继续用（`allow_healthy_records`），或整表失败（`fail_collection`）。compatibility 在集合不匹配时拦住写入。
- **搬得出、修得了。** portability 负责导出导入；repair 修损坏信封。collection query 只问「这张表现在能不能读、能不能写、附件挂齐了没」，不把存储实现露出来。

## 现役怎么拆

- `core/`：集合/记录状态、数据分级、隔离策略、记录信封规则。
- `api/`：App 保存、查询、批量提交、迁移、导出自己数据的入口。
- `plugin/`：App 自定义 schema、migrator、校验器；不另开一套存储。

现役尚未实现。不从 Archive 迁回源码。
