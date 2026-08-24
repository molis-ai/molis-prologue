# WO-ITEM-10-008 Authorization Grant 命令拓扑语义门纠偏

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / Authorization Grant test correction |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| depends_on | `WO-ITEM-10-003`（`done / accepted`） |
| 优先级 / 完成等级 | `P0 test correction` / `功能可用` |
| 迁移分类 | `借鉴`：只修 Prologue 自有 Contract oracle；vendor-in=`0` |

**完成说明（2026-08-24）：** Authorization Grant focused Rust 8/8通过；语义oracle覆盖三元组存在/相邻/顺序、全局严格排序、相对边界与capability exact binding。fresh scoped review Blocker/P1/P2=`0/0/0`，production命令常量与handler零改动。

## 1. 功能与目标

Authorization Grant 的三条 Host 命令已经正确注册在闭合集合中，且闭合集合仍按 ASCII/Unicode code-unit 排序。但 `item_10_authorization_grant.rs` 用历史数组下标断言 `clock_sample_v1` 位于索引 6。后续合法加入、并按字典序排在它之前的 `cancel_program_v1` 使这条断言失败，导致 `cargo test --workspace` 在生产行为正确时误报。

本切片只把测试从“历史下标快照”改为“当前 Contract 语义”：

1. 三条 Authorization Grant 命令都存在、相邻且顺序正确；
2. 它们位于 `atomic_list_v1` 之后、`clock_sample_v1` 之前；
3. 整个闭合命令集合保持严格排序；
4. `authorization-grant@1` 仍是 capability 表第一项，并精确绑定这三条命令。

## 2. 必要背景与系统边界

命令闭集的全局 owner 是 `prologue-host-contract`，具体 Tauri handler 由 Host 注册；本 test 只证明 ITEM-10 Authorization Grant 所拥有的三条命令仍在闭集和 capability 表中。后续其他 owner 合法增加命令时，不应要求本 Item 重签无关命令的绝对下标。

非目标：不改变 Host wire、命令数、命令排序、ACL、Grant 存储、nonce、expiry、channel proof 或错误语义。

## 3. 架构位置与调用链

```text
prologue-host-contract COMMAND_NAMES / CAPABILITY_COMMANDS
→ Tauri invoke handler registration
→ ITEM-10 Authorization Grant focused topology oracle
```

本 correction 只修改最后一层 test oracle；生产常量和 handler 均保持不变。

## 4. 技术逻辑

1. 保留 capability 数量和 `authorization-grant@1` 第一项语义；精确比较其三条 full command ID。
2. 用相邻 window 找到 inspect/issue/revoke 三元组，删除对历史绝对下标的依赖。
3. 验证整个闭合集合严格递增，且 Grant 三元组在 `atomic_list_v1` 后、`clock_sample_v1` 前。
4. 任一命令缺失、乱序、拆散、错误绑定或全局排序破坏都必须失败。

## 5. Contract

### CTR-ITEM-10-062

- **Surface：** 既有 Authorization Grant Host command topology 与 capability registration；无 public SDK surface 变化。
- **输入 / 输出：** `COMMAND_NAMES`、`CAPABILITY_COMMANDS` → test-only topology verdict。
- **稳定错误：** 沿用测试 assertion failure；不新增或修改 Grant runtime 错误。
- **Mock / 消费方：** Rust focused test消费闭集常量；真实消费者仍为 Tauri invoke handler与ACL。
- **版本：** Host command schema `1`；本 correction 不改 wire 或命令名。

## 6. 行为与边界

允许修改：

- `crates/prologue-host-tauri/tests/item_10_authorization_grant.rs`
- 本 Work Order
- 验收后由主 Session 串行更新 ITEM-10 README 与 roadmap 状态

禁止修改：

- `COMMAND_NAMES`、`CAPABILITY_COMMANDS` 或 Tauri invoke handler 的生产顺序；
- Authorization Grant 的存储、nonce、expiry、channel proof 或错误语义；
- 其他 Item 的测试与文档。

并发/恢复/回滚：N/A，test-only只读常量，无 I/O 或持久状态。安全：保持 capability exact binding，不能用 contains-only 检查放宽未知命令。

## 7. 验收

- 测试不再依赖全局命令数组的历史固定下标；
- 删除/重排任一 Grant 命令、破坏 Grant 三元组相邻性、把 Grant 放到 `atomic_list_v1` 之前或 `clock_sample_v1` 之后、破坏全局排序或 capability 绑定时，测试失败；
- Authorization Grant 定向 Rust 测试通过；
- Rust workspace 全量测试通过，或剩余失败有独立且可复现的其他 owner。

验证命令：

```bash
cd crates
cargo test -p tauri-plugin-prologue-host --test item_10_authorization_grant
cargo test --workspace
```

Definition of Done：

- 根因与修复范围和实际 diff 一致；
- focused test 通过；
- fresh scoped review 的 Blocker/P1 为 0；
- 主 Session 同步状态并建立聚焦本地 checkpoint。

## 8. 失败与恢复

若 semantic oracle 暴露真实生产闭集或 handler 漂移，停止本 correction并交回 Host/Contract owner；不得通过删除排序、相邻性或 capability exact binding 来恢复绿色。测试无 durable state，失败后只保留 scoped diff。

## 9. 开工顺序

1. 复现 workspace 唯一稳定 Rust 失败并读取 current command truth。
2. 对照 ITEM-10 command 码点 Contract，区分合法新增命令与 Grant 拓扑错误。
3. 改为相邻/相对顺序/capability exact binding oracle。
4. 运行 focused Rust、workspace Rust 与 fresh scoped review。
5. 主 Session 验收后同步 README/roadmap并建立聚焦 checkpoint。
