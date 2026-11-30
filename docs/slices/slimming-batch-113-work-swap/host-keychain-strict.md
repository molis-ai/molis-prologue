# host-keychain-strict（`HP-30` 跟进：Tauri 钥匙串只认当前格式、测试不碰产品条目）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)；前一刀见 [host-contract-c](./host-contract-c.md)。

## A. 必须改

无。公开导出、错误码和类型形状都没变。

## B. 行为变了

只有 Tauri Host 变了；Work 只用 Node Host，不需要改代码。

1. **Tauri 钥匙串条目只认当前格式** `<版本> <标签 JSON>\n<明文>`。没有头的裸密钥、只有版本的旧头（`<版本>\n<明文>`）和读不出的头一律当读失败，不再把整段原文当密钥：出网注入报 `MODEL_NETWORK_FAILED`，替换报 `CREDENTIAL_WRITE_FAILED`，查状态时版本为 0。上游没有更早格式的数据，不做迁移。

## C. 新增

无。

## D. 注意事项

- Rust 测试写的真钥匙串条目改落测试专用服务名 `prologue.test.credential`（凭据）和 `prologue.test.storage`（存储密钥），每条在测试结束时删掉（断言失败也删）；命令层测试经 `testing::init()` 装配，同样落在测试服务名下。产品服务名 `prologue.credential` / `prologue.storage` 不可配，`init` / `init_with_grants` 行为不变，没有新增配置入口。
