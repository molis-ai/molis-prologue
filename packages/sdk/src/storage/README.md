# storage

JS 侧的存储内核：原子提交、日志、租约、schema 迁移、大内容权威。真正的 SQLite 在 Host 里。这包把口接好、把指纹算对、崩了能对账。

旧代码实际在做这些事：

- **原子记录。** atomic-store：按 owner + kind 读写，commit 必须对上期望版本和 input fingerprint。支持单条和 batch，提交后能 inspect 恢复。
- **只追加的日志。** journal-store：按流追加、按 offset 读，有条数和字节上限。常跟租约围栏一起用，丢了围栏就不能继续写。
- **租约。** lease-store：acquire / renew / release，带 fence。别人占着就是 LEASE_HELD，自己丢了是 LEASE_LOST。
- **schema 迁移。** 对着 Host 的 inspect/apply，按目录一步步从 fromVersion 升到 toVersion，每步有 verified 回执。租约丢了或步失败就停，不跳步。
- **大内容谁说了算。** resource-content-authority 和 resource-reference-txn 管 result-resource 的分块内容、引用事务和清理。清不干净是 PURGE_UNCERTAIN，不能假装没了。

## 现役怎么拆

- `core/`：提交指纹、租约围栏、迁移步骤和对账规则。
- `api/`：其它包用的 store / journal / lease / migration 入口。
- `plugin/`：Host 实现这些口；测试可挂内存实现，合同不变。

现役尚未实现。不从 Archive 迁回源码。
