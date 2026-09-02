# WO-ITEM-06-013 R-D Admin CRUD module-local core

> Phase B 第一刀：把 Admin Domain 与 CRUD/query/delete 从 `kernel/admin` 收入 `admin/core`。core 不再直连 Host/Storage；freeze/attachment 仍留 `kernel/admin` 待下一刀。无 shim。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-013` / `CTR-ITEM-06-017` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-D Admin CRUD core` |
| 直接前置 | `WO-ITEM-06-012` Phase A consumer gate 已完成当前切片 |
| 后继 | freeze/attachment 归位；不得解释为 Phase B 完成、R-E 或 M2 |
| 迁移分类 | `直接迁移 + 适配复用`；vendor copy=`0` |
| 风险等级 | `A`：Admin owner 路径、Kernel 混杂、Host/Storage 边 |
| 完成等级 | `功能可用`：CRUD 行为等价；`kernel/admin` 仍保留 freeze/attachment/conformance-data |

## 1. 功能与目标

完成后：

```text
packages/sdk/src/admin/
└── core/{domain,application,index.ts}

packages/sdk/src/kernel/admin/   # 仅 freeze-service、attachment-registry、conformance-data
```

Domain：errors、exact-ref、commands、snapshot、stored-record、tombstone、delete-policy、delete-capability、delete-policy-kind。
Application：mutation-service、queries、delete-service、no-active-reference。
core 只依赖 Kernel；Host `AtomicStorePort` / Storage fingerprint 经 `kernel/store` 与 `kernel/clock` 消费，不 `from host/` 或 `from storage/`。
无 `kernel/admin` re-export 壳。

非目标：freeze/attachment 物理迁、删整个 `kernel/admin`、Composition/Host SCC、M2、`WO-ITEM-06-010` public。

## 2. 架构

```text
foreign adapters → admin/core
                → kernel/admin freeze/attachment（下一刀）
admin/core → Kernel only
```

## 3. 允许修改

`packages/sdk/src/admin/**`、`packages/sdk/src/kernel/admin/**`、各模块 `adapters` 与 Admin-owned testing 的 specifier、`packages/sdk/test/item-06/**` 及相关行为测试路径 oracle、ITEM-06 docs、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、M2 WO。

## 4. Contract

### CTR-ITEM-06-017

- **Surface：** `admin/core/index.ts` 为内部 surface，不是 package public。
- **输入 / 输出：** CRUD/query/delete factory 与类型保持；只改 specifier。
- **版本：** topology revision `1`。

## 5. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-06 \
  packages/sdk/test/item-03/credential-admin.test.ts \
  packages/sdk/test/item-03/model-admin.test.ts \
  packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
```

item-06 跑两次。topology：存在 `admin/core`；core 零 `host/`、`storage/`、`kernel/admin`；CRUD 文件不在 `kernel/admin`；无 shim。

## 6. 失败与恢复

失败回滚本刀，不加 scanner exemption 或旧路径壳。

本 WO 已于 2026-08-26 完成实现与本切片验收。Admin CRUD Domain/Application 已在 `admin/core`；core 零 Host/Storage/`kernel/admin` specifier。`kernel/admin` 仅留 freeze-service、attachment-registry、conformance-data。topology `2/2`，item-06 两次 `15/269`，相关 Admin consumer 绿，`ARCHITECTURE_VALID`。不删 `kernel/admin`，不解冻 freeze 归位或 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
