# WO-ITEM-06-015 R-D 清除 kernel/admin

> Phase B 第三刀：conformance-data 归 `admin/core/domain`；Admin-owned testing 归 `admin/testing`；删除 `kernel/admin`。无 shim、无双 owner。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-015` / `CTR-ITEM-06-019` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-D Admin owner closure` |
| 直接前置 | `WO-ITEM-06-014` |
| 后继 | Kernel/Host/Storage 反向边；不得解释为 R-E/M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A` |
| 完成等级 | `功能可用`：`packages/sdk/src/kernel/admin` 不存在 |

## 1. 目标

```text
admin/core/domain/conformance-data.ts
admin/testing/{admin-conformance,admin-fixtures}.ts
```

`packages/sdk/src` 与 `packages/sdk/test` 生产/测试 specifier 不含 `kernel/admin`。无 re-export 壳。

非目标：Function prepare 空文件、Host/Storage SCC、M2、`WO-ITEM-06-010` public。

## 2. 允许修改

admin/**、`packages/sdk/src/testing/admin-*.ts`、全部 `kernel/admin` consumer specifier、ITEM-06 tests/docs、GOAL/roadmap。禁止行为 fixture expected、public export、Host Rust、M2。

## 3. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-06 \
  --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
```

两次绿。topology：`kernel/admin` 目录为 0；src 无 `kernel/admin` specifier。

本 WO 已于 2026-08-26 完成实现与本切片验收。conformance-data 在 `admin/core/domain`；Admin-owned testing 在 `admin/testing`；`packages/sdk/src/kernel/admin` 已删除；src/test 无 `kernel/admin` import specifier。topology `2/2` + closure `3/3`，item-06 两次 `15/270`，`ARCHITECTURE_VALID`。不解冻 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
