# WO-ITEM-02-021 — Dispatch Fence Product Claim Re-delegation

> 本页是 docs-only：把 [`WO-ITEM-02-020`](./WO-ITEM-02-020.md) 已冻的 16-file union **领取权**从 [`WO-ITEM-10-003-A`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md) 父页改委托给 [`WO-ITEM-10-003-A-F`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-F.md)。本页不写产品、不改 16 条 membership、不发明 command / digest。不得把 10-003-A / 10-003 / 12-005 / 03-012 / 07-009 整页标 ready。accepted 拓扑仍是 31/10。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 解除「003-A 父页 ready/ready 才能领 union」与「003-A 整页不得标 ready」的死锁 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码 |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 02-019 IDs + 02-020 16 条 + 003-A-A/C/D/E | **closed** |
| `02` 003-A-F 产品 / 31→34 | **out of scope** |
| `03` 003-A / 12-005 / 10-003 整页 | **out of scope** |

本页只改委托。不关 `BLOCK-12-005-04`。不把 34/11 写成 accepted。

**最终验收：`ACCEPT`。** docs-only；`ARCHITECTURE_VALID`。产品 allowlist 空。003-A / 12-005 / 10-003 仍 `incomplete/blocked`。

## 1. 功能与目标

02-019 / 02-020 把一次产品实现委托给 **WO-ITEM-10-003-A**，且要求该页页首 `ready/ready`。之后 003-A 被切成 A-A～A-E：信封、retry/mint、Host-private 表已验收；**父页必须保持 `incomplete/blocked`**（Grant / `executorRef` / 整页 service 仍开）。Evaluator 禁止把 003-A 整页标 ready。于是 16 条 union **无人可领**。

本页冻结：

- 领取权唯一目标改为 **WO-ITEM-10-003-A-F**；
- 003-A-F **只有**页首 `ready/ready` 时，才可在一个串行 diff 内写 02-020 §4.2 原 16 条 + 该页自点名的 ITEM-10 语义文件；
- 003-A 父页、10-003、12-005 页首保持 `incomplete/blocked`；
- accepted 拓扑在 003-A-F **产品** accepted 前仍是 31/10；accepted 之后才是 34/11。

不改 02-019 三 command / ACL / factory 字面。不增删 02-020 16 条。不交付 handler / Port / toml。

### 1.1 非目标

改 `lib.rs`、建 ACL toml、写 `createTauriDispatchFencePort`、改 `COMMAND_NAMES`、发明第四 JS command、把 `assert_active` 做成 IPC、标 003-A / 12-005 / 10-003 ready、占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

## 2. 必要背景与系统边界

已验收：02-019 IDs；02-020 union；003-A-A/C 信封；003-A-D retry + mint；003-A-E `DispatchFenceState`（无 JS command）。

ITEM-02 拥有领取权。ITEM-10 拥有 fence 行与 Domain 比较。12-005 仍不得领 02-016。

## 3. 架构位置与调用链

```text
future 10-003-A-F（本页不存在）
→ createTauriDispatchFencePort().issue|inspect|revoke
→ 02-020 原 16 条 shared Host/plugin
→ 003-A-E DispatchFenceState
```

## 4. 技术逻辑

### 4.1 改委托（现在冻结）

| 原句（02-019 / 02-020） | 本页裁决 |
|---|---|
| 一次产品委托 **WO-ITEM-10-003-A** | 改为 **WO-ITEM-10-003-A-F** |
| 003-A 页首 `ready/ready` 才能领 16 条 | 改为 **003-A-F** 页首 `ready/ready` 才能领 |
| 003-A 产品 accepted 后 34/11 | 改为 **003-A-F** 产品 accepted 后 34/11 |

16 条路径、三 command、`prologue-host:dispatch-fence`、`createTauriDispatchFencePort`、零 `PrologueHost` field、禁止第四 JS command：全部仍以 02-019 / 02-020 为准。

### 4.2 本页产品 allowlist

**empty。** 不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。

允许修改：

```text
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-021.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-019.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-020.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-B.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

## 5. Contract

消费 accepted `CTR-ITEM-02-002`。不新增 Item 级 CTR。command-specific value 仍归 003-A 家族。

**版本：** 把领取权交回 003-A 父页、增删 16 条、或发明第四 command 均须 ITEM-02+10 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- accepted 31/10 与 default16 不变。
- 003-A / 12-005 / 10-003 页首保持 `incomplete/blocked`。

## 7. 验收

docs-only。`cwd=/Users/yijunwang/code/prologue`：

```bash
node scripts/check-architecture.mjs --verify-only
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock
- [x] 领取权字面已改为 003-A-F；02-020 16 条未改
- [x] 003-A / 12-005 / 10-003 页首仍 `incomplete/blocked`
- [x] 未把 34/11 写成 accepted

## 8. 失败与恢复

若有人把 003-A 父页标 ready、静默让子切片领 union、发明第四 command、或改 16 条 membership，立即停止。

## 9. 开工顺序

页首已 `ready / done`。003-A-F 现在可以标 `ready/ready` 并领产品。003-A / 12-005 / 10-003 保持 blocked。
