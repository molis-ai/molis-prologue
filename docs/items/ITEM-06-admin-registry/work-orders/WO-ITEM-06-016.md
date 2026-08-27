# WO-ITEM-06-016 外国 production 经 Admin core index 消费 Application

> R-F 剩余零计数：跨模块不得 deep import 对方 Application。外国 production adapter 改走 `admin/core/index.js`。不解冻 `WO-ITEM-03-029`，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-016` / `CTR-ITEM-06-020` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F foreign Application deep import = 0` |
| 直接前置 | `WO-ITEM-06-015` Admin core 已闭合；`WO-ITEM-01-025` Gate 证据已绿 |
| 后继 | 不得解释为 R-F accepted 或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：外国 production 零 `admin/core/application/` specifier；行为等价 |

## 1. 功能与目标

GOAL.md §4.6 R-F 要求跨模块 Application deep import 为 0。当前外国 adapter 仍直连 `admin/core/application/{mutation,queries,delete,freeze,attachment,no-active-reference}`。Admin `core/index.ts` 已 named re-export 这些 factory/type。

完成后：`packages/sdk/src` 中非 `admin/` 的 production 文件不再出现 `admin/core/application/` specifier。Admin 自己的 core 内部路径不变。无 shim。

非目标：搬 Host Tauri feature Port、改 Admin 算法/错误码、public export、解冻 029 / 008 / 010、M2、composition/core 反向边。

## 2. 必要背景与系统边界

冻结基线：item-06 与受影响 consumer suite 全绿。本刀只改 specifier；fixture expected、错误码、CAS/freeze 行为不变。ITEM-06 owner tests 可以继续直连 application 文件以证明 declaration owner。

## 3. 架构位置与调用链

```text
foreign adapters → admin/core/index.ts → admin/core/application/*
admin/core/**    → 仍可同模块深路径
```

## 4. 技术逻辑

允许：外国 `packages/sdk/src/{agent,app-data,function,model,policy,tool}/adapters/**` 的 Admin Application specifier、断言这些 specifier 的 topology 测试（含 `packages/sdk/test/item-03/model-core-boundary.test.ts`、`packages/sdk/test/item-08/p0/agent-module-core.test.ts`、必要时 item-03 vi.mock specifier）、`packages/sdk/test/governance/rf-gate-topology.test.ts`、ITEM-06 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止：改 Admin application 实现、public export、Host Rust、M2 WO、`WO-ITEM-03-029`、历史 accepted WO 正文、scanner exemption。

## 5. Contract

### CTR-ITEM-06-020

- **Surface：** `admin/core/index.ts` 作为外国 production 消费 Admin Application 的唯一 specifier。不是 package public。
- **输入 / 输出：** 既有 mutation/query/delete/freeze/attachment/no-active factory 与 type 保持；只改外国 specifier。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** 外国 Admin registration/freeze/attachment adapters；ITEM-06 owner tests 仍可深路径。
- **版本：** topology revision `1`。外国 production 恢复 `admin/core/application/` 为 breaking。

## 6. 行为与边界

沿用当前 Behavior。specifier 迁移不得改变 Admin CAS、freeze、attachment 或 tombstone 结果。N/A：并发新语义、public Admin、Host ACL。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-06 \
  packages/sdk/test/governance/rf-gate-topology.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-06 跑两次。topology：外国 production 零 `admin/core/application/` specifier。

## 8. 失败与恢复

失败回滚本刀 specifier，不加 shim 或 scanner exemption。

## 9. 开工顺序

先改外国 adapter specifier 与断言路径的 topology，再锁 Gate topology。未全绿前不得把 GOAL 写成 R-F accepted 或 M2。

本 WO 已于 2026-08-27 完成实现与本切片验收。外国 production 零 `admin/core/application/` specifier。item-06 两次 `15 files / 270 tests`，Gate topology `3/3`，`ARCHITECTURE_VALID`。不解冻 008 / 010 / 029，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
