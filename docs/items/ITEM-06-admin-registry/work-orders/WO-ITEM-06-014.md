# WO-ITEM-06-014 R-D Admin freeze/attachment 归位

> Phase B 第二刀：把 freeze-service 与 attachment-registry 收入 `admin/core`。core 不直连 Host/Storage。conformance-data 仍留 `kernel/admin` 待下一刀。无 shim。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-014` / `CTR-ITEM-06-018` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-D Admin freeze core` |
| 直接前置 | `WO-ITEM-06-013` |
| 后继 | `WO-ITEM-06-015` 清 `kernel/admin`；不得解释为 R-E/M2 |
| 迁移分类 | `直接迁移 + 适配复用`；vendor copy=`0` |
| 风险等级 | `A` |
| 完成等级 | `功能可用`：freeze/attachment 行为等价 |

## 1. 目标

`admin/core/application/freeze-service.ts`、`admin/core/application/attachment-registry.ts`。core 只依赖 Kernel。`kernel/admin` 仅留 conformance-data。无旧路径壳。

非目标：删 `kernel/admin`、testing 归位、M2。

## 2. 允许修改

`packages/sdk/src/admin/**`、`packages/sdk/src/kernel/admin/**`、freeze/attachment consumer specifier、ITEM-06 tests/docs、GOAL/roadmap。禁止 fixture expected 行为值、public export、Host Rust、M2。

## 3. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-06 \
  --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
```

两次绿。topology：freeze/attachment 不在 `kernel/admin`；admin core 零 `host/`、`storage/`。

本 WO 已于 2026-08-26 完成实现与本切片验收。`admin/core/application/{freeze-service,attachment-registry}.ts` 经 Kernel store/clock 消费，不直连 Host/Storage。`kernel/admin` 仅留 conformance-data。topology `2/2`，item-06 两次 `15/269`，`ARCHITECTURE_VALID`。不删 `kernel/admin`，不解冻 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
