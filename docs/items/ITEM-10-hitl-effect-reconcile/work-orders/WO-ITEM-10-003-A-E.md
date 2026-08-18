# WO-ITEM-10-003-A-E Host-private dispatch fence 表

> 本页是 ACT-ITEM-10-003-A 的 **A-E** 唯一开工入口。实现者只读本页、CTR-ITEM-10-033、已验收 003-A-A/C/D、12-008 `PolicyReceiptState` 姿势、02-020 union。这是一份可独立观察的组合切片：process-private fence 表 issue/inspect/revoke + private `assert_active`。**不得把 10-003-A / 12-005 / 007 / 008 整页标 ready。** 不得改 accepted 31/10、不得登记三 JS command、不得发明 digest、不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-003` 切片 `10-003-A-E` / `CTR-ITEM-10-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Rust `DispatchFenceState` + `HostState` 挂载 + handshake bind + focused Rust 测试。**不覆盖** 02-020 三 command / ACL / 31→34 |
| 已完成前置 | 003-A-A/C/D `done`；02-019/020 登记+union；12-008 表姿势 |
| 直接后继 | 003-A 整页 / JS Port / 12-005 lease 仍 blocked。本页 **产品** accepted 后可关 `BLOCK-12-005-04` 源，12-005 整页仍 blocked |
| 迁移分类 | `适配复用` 12-008 mutex/CSPRNG/restart；003-A-D mint；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A-A/C/D + 12-008 表姿势 + 02-020 | **closed** |
| `02` 三 JS command / 34/11 / ACL toml | **out of scope** |
| `03` 003-A / 12-005 / 007 / 008 整页 | **out of scope** |

本页关闭 003-A 的 **Host-private 表 + private assert 半边**。不把 003-A 标 ready。

**最终验收：`ACCEPT`。** focused Rust 6/6；`COMMAND_NAMES.len()==31`；`ARCHITECTURE_VALID`。003-A / 12-005 / 007 / 008 整页仍 blocked。

## 1. 功能与目标

在 `HostState` 内放一张与 12-008 同构的 process-private 表：

1. `issue`：闭集五键 → mint `fence:`+URL_SAFE_NO_PAD(32) → 绑三元组
2. `inspect`：两键 ref → 七键 snapshot
3. `revoke`：三键 → `active` 推 `revoked`；已 revoked 回放
4. `assert_active(authority, fence_id, effect_ref, revision, input_hash)`：同一 mutex，不读 Clock

不注册 Tauri command，accepted 31/10 不变。JS 不能走 Port。测试直接调 `DispatchFenceState`。

### 1.1 控制顺序

- 闭集 decode（003-A-A/C 键）→ attested authority → 幂等/容量 → mint/inspect/revoke/assert
- 同 attested + 同 key + 同三元组 replay 同一 ref，不二次 CSPRNG
- 同 key 换三元组 → `FENCE_IDEMPOTENCY_CONFLICT`
- revoke 同 key 同 ref replay；换 ref conflict
- restart 清空表；旧 ref `FENCE_NOT_FOUND`
- 每 attested 上限复用 12-008 `16384`，满则 `FENCE_UNAVAILABLE`
- extra-key / 禁止键 → `FENCE_INPUT_INVALID`
- 无 TTL / Clock / digest / `fencedAt` / Grant / lease

### 1.2 非目标

`dispatch_fence_*_v1` command、ACL toml、`createTauriDispatchFencePort` 产品接线、改 `COMMAND_NAMES`、改 default.toml、AtomicStore、JS Map。

## 2. 必要背景与系统边界

ITEM-10 拥有表字段与 assert。ITEM-02 拥有 `lib.rs` 长期 owner；本切片只许 additive `mod dispatch_fence` + `HostState` 字段 + handshake `bind_transport`。不领 02-020 其余 14 条。

## 3. 架构位置与调用链

```text
handshake
→ bind_transport(label, attested owner/runtime/epoch)

test / future native command
→ DispatchFenceState.issue|inspect|revoke|assert_active
→ 七键 snapshot 或 FENCE_*
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-B.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-E.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-01-repository-governance/roadmap.md
crates/prologue-host-tauri/src/dispatch_fence.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_10_dispatch_fence.rs
packages/sdk/test/fixtures/item-10/dispatch-fence-table.v1.json
```

禁止改 003-A-A/C 产品、`COMMAND_NAMES`、default.toml、ACL generated、`FX-ITEM-10-001`～`009`。fixture `FX-ITEM-10-010`。

## 5. Contract

### CTR-ITEM-10-033

**Surface：** `DispatchFenceState` + `HostState.dispatch_fences`。无 public JS export。无 Tauri command。

**输入 / 输出：** 003-A-A 五键 / 003-A-C 两键三键 / 七键 snapshot。assert 无 IPC。

**稳定错误：** 八码 + 003-A-D retry 表。

**版本：** `1`。改 31/10 / 加 JS command / 发明 digest 为 breaking。

## 6. 行为与边界

不 persist Store。无 `Date`。无 digest。AtomicStore / JS Map 不是权威。

## 7. 验收

```bash
cargo test -p tauri-plugin-prologue-host --test item_10_dispatch_fence -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

至少：issue 合法；replay 同 ref；conflict；inspect；revoke 后 assert=`FENCE_REVOKED`；restart `NOT_FOUND`；authority mismatch；extra-key。`COMMAND_NAMES.len()==31`。

## 8. 失败与恢复

需要改 31/10、发明 digest、把 003-A / 12-005 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。003-A / 12-005 / 007 / 008 保持 blocked。
