# WO-ITEM-02-042 R-D PrologueHost 去掉 feature Port 字段

> Phase C 第三刀：`PrologueHost` 只保留 Host-owned ports。`authorizedRoot` / `policyReceipt` 不再出现在 `host/contract.ts`。Host contract 零 Agent/Policy specifier。无 shim。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-042` / `CTR-ITEM-02-029` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review `Blocker/P1/P2 = 0/0/0` |
| 优先级 / Milestone | `P0` / `R-D Host contract feature-field detach` |
| 直接前置 | `WO-ITEM-02-041` |
| 后继 | fingerprint Kernel owner；不得解释为 R-E/M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A` |
| 完成等级 | `功能可用`：`host/contract.ts` 零 `agent/`、`policy/` specifier |

## 1. 功能与目标

`PrologueHost` 目前仍 type-import `AuthorizedRootPort` 与 `PolicyReceiptPort`，让 Host contract 进入 feature 源图。完成后该 interface 只含 handshake/clock/store/secureContent/schema。构造这些 feature Port 的 Tauri/Memory/Fault host 用本地交叉类型或 MemoryHost 扩展保留运行时字段；测试与 composition 不经过 Host contract 取这两种 Port 类型。

非目标：把 Tauri feature adapter 迁出 `host/tauri`；改 public export；搬 fingerprint；M2。

## 2. 必要背景与系统边界

`02-041` 已拆除未入字段的六条转口。剩下两条是真实字段。ITEM-02 Contract 历史文字可保留旧字段；current Host contract source 不再声明它们。Host Tauri 仍实现这两个 Port，但不把它们写进平台 Host 类型袋。

## 3. 架构位置与调用链

```text
host/contract.ts  PrologueHost  # Host-owned ports only
host/tauri/adapter.ts           # 运行时仍挂 authorizedRoot/policyReceipt
testing/memory-host.ts          # MemoryHost 扩展这两字段
testing/fault-host.ts           # 本地交叉类型
```

## 4. 技术逻辑

从 `PrologueHost` 删除两字段与对应 import。MemoryHost / FaultHost / Tauri factory 用交叉类型保住运行时形状。shared-kernel `HOST_PORT_IMPORTS` 去掉 Agent/Policy。Admin testing 的 `StablePage` 改从 `kernel/store` 取，去掉 Admin→Host contract 边。无 Host 转口壳。

## 5. Contract

### CTR-ITEM-02-029

- **Surface：** current `PrologueHost` 不含 `authorizedRoot` / `policyReceipt`。Memory/Tauri host 对象运行时字段保留。
- **输入 / 输出：** handshake 与既有 Host-owned port 行为不变。
- **版本：** topology revision `1`。

## 6. 行为与边界

Memory/Tauri/Fault host 的 authorizedRoot/policyReceipt 方法集与错误码不变。`host/contract.ts` 不含 `agent/`、`policy/`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02 \
  --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
```

两次绿。topology：`host/contract.ts` 零 `agent/`、`policy/`；`PrologueHost` 无那两个字段。

## 8. 失败与恢复

失败回滚本刀，不加 scanner exemption 或 Host 转口壳。

## 9. 开工顺序

1. 从 contract 删除字段与 import。
2. 交叉类型保住 Memory/Tauri/Fault 运行时。
3. 更新 oracle，跑 item-02 两次与 architecture。

本 WO 已于 2026-08-30 formal accepted。`host/contract.ts` 零 Agent/Policy specifier；`PrologueHost` 不含 authorizedRoot/policyReceipt。MemoryHost 扩展这两字段；Tauri/Fault 运行时仍挂字段。040→043 fresh A级整链review `Blocker/P1/P2=0/0/0`；7 个 focused files `74/74`、strict TypeScript 与 `ARCHITECTURE_VALID`。不解冻 M2。
