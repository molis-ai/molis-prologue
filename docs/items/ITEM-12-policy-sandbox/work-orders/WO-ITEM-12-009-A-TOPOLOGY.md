# WO-ITEM-12-009-A-TOPOLOGY — ITEM-12 Host capability topology 测试纠偏

> 本页只纠正 accepted PolicyReceipt 与 permission snapshot relation 的同根因 Rust topology regression：各测试继续证明自己 owner 的 exact commands、canonical 顺序、注册存在和 default ACL 隔离，但不再把后续正交 Host capability 增长误判成 ITEM-12 失败。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-008` + `ACT-ITEM-12-009-A` correction / `CTR-ITEM-12-003` + `CTR-ITEM-12-011` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `M3` maintenance |
| 已完成前置 | `WO-ITEM-12-008`、`WO-ITEM-12-009-A` `done/accepted`；production command/capability/permission manifests source current |
| 覆盖 | PolicyReceipt exact-three 与 relation exact-four topology regressions；不改 production command、capability、ACL 或产品行为 |
| 迁移分类 | `全新实现`的测试纠偏；Adeptify vendor/copy=`0` |

**完成说明（2026-08-24）：** relation与PolicyReceipt两个topology gate均已从全局历史计数收窄为owner exact commands、唯一capability、registry/full-ID同位配对及default ACL隔离。focused Rust 20/20、workspace全绿（macOS Keychain原有1项ignored）、fresh review Blocker/P1/P2=`0/0/0`；production零改动。

## 1. 功能与目标

把 `item_12_policy_receipt` 与 `item_12_permission_snapshot_relation` 中已经漂移的全局 command/capability 数量断言，分别收窄为各自 owner 的稳定语义。用户结果是新增正交 Host command 后，ITEM-12 不再误报；本 owner command 缺失、改序、改 namespace、脱离 full-id 配对或泄漏进 default ACL 仍会失败。

## 2. 必要背景与系统边界

`WO-ITEM-12-008` 与 `009-A` 交付时全局 topology 数量是当时的集成快照；当前 production topology 已由其他 owner 合法增长。ITEM-12 稳定拥有的是 capability `policy-receipt@1` exact three、`permission-snapshot-relation@1` exact four，以及二者的 explicit-only ACL 边界。既有测试继续分别证明：receipt 缺 ACL 时 Host row/mint 为零、授权后 handler 可写一行；relation 缺 ACL 时 handler/SQLite 均为零。

非目标：修改 `COMMAND_NAMES`、`FULL_COMMAND_IDS`、`CAPABILITY_COMMANDS`、permission TOML、Tauri handler、relation transaction、ITEM README、roadmap、ox 投影或其他过期 topology 测试。

## 3. 架构位置与调用链

```text
independent exact-four expectation
→ CAPABILITY_COMMANDS relation owner entry
→ COMMAND_NAMES registered name + canonical position
→ FULL_COMMAND_IDS same-position namespace pairing
→ DEFAULT_COMMAND_NAMES exclusion
→ existing missing-ACL invoke → handler/SQLite zero

independent exact-three expectation
→ CAPABILITY_COMMANDS PolicyReceipt owner entry
→ COMMAND_NAMES/FULL_COMMAND_IDS canonical pairing
→ DEFAULT_COMMAND_NAMES exclusion
→ existing denied invoke → row/mint zero
→ explicit ACL invoke → active receipt row one
```

测试只读 `prologue-host-contract` 的 production constants；不引入第二 command registry，不调用网络、文件、Clock 或持久化成功路径。

## 4. 技术逻辑

允许修改：

- `crates/prologue-host-tauri/tests/item_12_permission_snapshot_relation.rs`
- `crates/prologue-host-tauri/tests/item_12_policy_receipt.rs`
- 本 Work Order

测试必须：

1. 从 `CAPABILITY_COMMANDS` 唯一找到 `permission-snapshot-relation@1` 与 `policy-receipt@1`。
2. 将两组 capability commands 按顺序分别与 independent exact-four / exact-three full IDs 比较。
3. 对每条 owner command 剥离固定 plugin namespace，证明 name 存在，且 `COMMAND_NAMES` 与 `FULL_COMMAND_IDS` 在同一位置配对。
4. 证明各 owner commands 在全局 registry 中保持 canonical 相对顺序，并全部不属于 `DEFAULT_COMMAND_NAMES`。
5. 不断言全局 command、capability 或 default 的固定数量；不削弱 relation handler/SQLite 或 receipt row/mint 的现有 ACL 负向测试，也保留 receipt 显式授权成功触达 state 的正向门。

禁止修改 production source、manifest、generated permission、其他测试、README、roadmap、ox 或 public API。

## 5. Contract

### CTR-ITEM-12-003

**Surface：** Rust test-only PolicyReceipt topology/ACL gate；production capability 保持 `policy-receipt@1` exact three，permission 仍为 explicit `policy-receipt`。

**输入 / 输出：** 输入为 source-current Host contract constants 与 Tauri MockRuntime；任一 receipt command 缺失、改序、错 namespace/配对或进入 default ACL 时失败。未授权 issue 的 row/mint 必须为零，显式授权后 active row 必须为一。

**稳定错误：** 本切片不改产品错误。缺显式 permission 继续由 Tauri ACL 在 handler/state 前拒绝；合法显式 ACL 保持 existing success envelope。

**Mock / 消费方：** `item_12_policy_receipt` 消费 production constants 与真实 plugin handler/state test seam；MockRuntime 只提供 ACL context，不替代 Host authority table。

**版本：** `policy-receipt@1` exact-three commands 或 ACL 边界变化需 ITEM-02 + ITEM-12 security Contract review；其他 owner additive command/capability 不构成本 Contract 变化。

### CTR-ITEM-12-011

**Surface：** Rust test-only relation topology gate；production capability 保持 `permission-snapshot-relation@1` exact four，permission identifier 仍为 explicit `permission-snapshot-relation`。

**输入 / 输出：** 输入为 source-current `CAPABILITY_COMMANDS`、`COMMAND_NAMES`、`FULL_COMMAND_IDS`、`DEFAULT_COMMAND_NAMES`；成功无产品输出，任一 owner command 缺失、改序、错 namespace/配对或进入 default ACL 时测试失败。

**稳定错误：** N/A；本切片不改产品错误。未授权 invoke 仍必须在 handler/SQLite 前由 Tauri ACL 拒绝。

**Mock / 消费方：** `item_12_permission_snapshot_relation` 使用 Tauri `MockRuntime`；topology 断言消费 production contract constants，ACL 负向用现有 row-count seam 证明副作用为零。

**版本：** relation capability 与 command wire 仍为 v1。exact four、顺序、plugin namespace或 explicit-only 边界变化需要 ITEM-02 + ITEM-12 Contract review；其他 owner 增加 command/capability 不构成本 Contract 变化。

## 6. 行为与边界

- 安全：relation 与 PolicyReceipt commands 不进入 default ACL；缺 explicit ACL 时 relation handler/SQLite 为零、receipt row/mint 为零；receipt 显式授权后可触达 state。
- 并发、幂等、崩溃、恢复：N/A；不改 transaction 测试与实现。
- 兼容：全局 topology 可 additive 增长；relation exact-four 和 wire 顺序不可静默漂移。
- 回滚：仅回滚本测试与本 WO；不碰 production registry。

## 7. 验收

```bash
cargo test --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_12_permission_snapshot_relation -- --nocapture
cargo test --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_12_policy_receipt -- --nocapture
```

Definition of Done：

- [x] 两个测试均无全局固定数量断言。
- [x] relation exact-four 与 PolicyReceipt exact-three 的 capability order、registered/full-id pairing、default ACL exclusion 均有直接断言。
- [x] relation missing-ACL handler/SQLite 零触达与 receipt denied row/mint 零、allowed active row 一均通过。
- [x] 两个 focused Rust 全绿；diff 仅限 allowlist。

## 8. 失败与恢复

若 exact-four / exact-three 与 production capability 不一致，先报告具体 command/order 差异，不通过更新全局数字绕过。若缺 ACL 已触达 relation handler/SQLite 或 receipt row/mint，停止并交回 ITEM-02/12 security Contract review。本切片不修复 workspace 中下一个外国 owner 失败。

## 9. 开工顺序

1. 复现旧全局数量断言失败。
2. 用 owner exact-four / exact-three + production registry/capability truth 改写两个 topology gates。
3. 跑两个 focused Rust，检查 scoped diff。
4. focused 通过后可只读运行 `cargo test --workspace` 定位下一个 blocker；不跨 owner 修改。
