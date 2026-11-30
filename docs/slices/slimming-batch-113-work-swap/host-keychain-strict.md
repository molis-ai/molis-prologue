# host-keychain-strict（`HP-30` 跟进：Tauri 钥匙串只认当前格式、测试不碰产品条目）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)；前一刀见 [host-contract-c](./host-contract-c.md)。

## A. 必须改

只涉及 Rust crate `prologue-host-tauri` 的 `testing` 模块（集成测试用，不是公开 API）；SDK 公开导出、错误码和 TS 类型都没变，Work 不需要改代码。

- `testing` 模块只在 `testing` 特性打开时才有（本 crate 的集成测试经自身 dev 依赖打开）；产品构建里没有它，也没有测试服务名。
- `testing::credential_write` / `credential_replace` / `credential_delete` 改写到测试服务名 `prologue.test.credential`（原为产品名 `prologue.credential`）。
- `Storage::new` 不再公开；测试只能经 `Storage::with_key_id` 建实例，它只落在测试服务名 `prologue.test.storage` 下。`with_key_id`、`with_key_lock_base`、`forget_key` 也只在 `testing` 特性下才有。

## B. 行为变了

只有 Tauri Host 变了；Work 只用 Node Host，不需要改代码。

1. **Tauri 钥匙串条目只认当前格式** `<版本> <标签 JSON>\n<明文>`。没有头的裸密钥、只有版本的旧头（`<版本>\n<明文>`）和读不出的头一律当读失败，不再把整段原文当密钥：出网注入报 `MODEL_NETWORK_FAILED`，替换报 `CREDENTIAL_WRITE_FAILED`。上游没有更早格式的数据，不做迁移。
2. **Tauri `credential_inspect` 对格式不对的条目报 `missing`、版本 0**（原报 `ready`）——出网也读不出它，App 该请用户重填。条目不在仍是 `missing`，钥匙串开不出来仍是 `unavailable`。状态和版本改为一次读出，读到的原文在每条路上清零。

## C. 新增

- `testing::init()` / `testing::init_granted(tiers)`：与 `init` / `init_granted` 同一套命令与装配，凭据和存储密钥只落在测试服务名下（`init_with_grants` 已在 [host-contract-a](./host-contract-a.md) 改为 `init_granted`）。
- `testing::STORAGE_TEST_SERVICE`：存储测试服务名常量。
- crate 特性 `testing`（只给本 crate 的集成测试）。

## D. 注意事项

- Rust 测试写的真钥匙串条目落在测试服务名 `prologue.test.credential`（凭据）和 `prologue.test.storage`（存储密钥），每条在测试结束时删掉（断言失败也删）；命令层测试全部经 `testing::init*` 装配。产品服务名 `prologue.credential` / `prologue.storage` 不可配，`init` / `init_granted` 行为不变，没有新增配置入口。
