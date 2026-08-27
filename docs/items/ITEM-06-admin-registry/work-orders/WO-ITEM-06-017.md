# WO-ITEM-06-017 外国 production 经 Admin core index 消费 Domain

> R-F 续刀：外国 production 不再 deep import `admin/core/domain/*`。补齐 core index 已消费的 named projector。不解冻 008 / 010 / 029，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-017` / `CTR-ITEM-06-021` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F foreign Admin Domain deep import = 0` |
| 直接前置 | `WO-ITEM-06-016` 已切断外国 Application deep import |
| 后继 | 不得解释为 R-F accepted 或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：外国 production 零 `admin/core/domain/` specifier；行为等价 |

## 1. 功能与目标

`WO-ITEM-06-016` 只切断 Application 深路径。外国 adapter 仍直连 `admin/core/domain/{errors,exact-ref,snapshot,commands,stored-record,tombstone,delete-policy}`。本刀把这些 specifier 改到 `admin/core/index.ts`，并补齐 index 已在外国消费但未 named export 的类型/函数。

完成后：`packages/sdk/src` 非 `admin/` production 零 `admin/core/domain/` 与 `admin/core/application/` specifier。无 shim。

非目标：搬 Host Tauri feature Port、改 Admin 算法/错误码、public export、解冻 029、M2、composition/core 路径。

## 2. 必要背景与系统边界

冻结基线：item-06 全绿。本刀只改 specifier 与 core index named export。ITEM-06 owner tests 可继续深路径。

## 3. 架构位置与调用链

```text
foreign adapters → admin/core/index.ts → admin/core/{domain,application}/*
admin/core/**    → 仍可同模块深路径
```

## 4. 技术逻辑

允许：外国 `packages/sdk/src/{app-data,function,model,policy,tool}/adapters/**` 的 Admin Domain specifier、`admin/core/index.ts` 补 named export、`packages/sdk/test/governance/rf-gate-topology.test.ts`、ITEM-06 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止：改 Domain 算法、public export、Host Rust、M2 WO、`WO-ITEM-03-029`、历史 accepted WO 正文、scanner exemption。

## 5. Contract

### CTR-ITEM-06-021

- **Surface：** `admin/core/index.ts` 作为外国 production 消费 Admin Domain 的唯一 specifier。不是 package public。
- **输入 / 输出：** 既有 error/ref/snapshot/command/stored-record/tombstone/delete-policy 保持；只改外国 specifier 与 index projector。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** 外国 Admin adapters；ITEM-06 owner tests 仍可深路径。
- **版本：** topology revision `1`。外国 production 恢复 `admin/core/domain/` 为 breaking。

## 6. 行为与边界

沿用当前 Behavior。specifier 迁移不得改变 Admin CAS、snapshot、tombstone 结果。N/A：并发新语义、public Admin、Host ACL。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-06 \
  packages/sdk/test/governance/rf-gate-topology.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-06 跑两次。topology：外国 production 零 `admin/core/domain/` specifier。

## 8. 失败与恢复

失败回滚本刀 specifier 与 index projector，不加 shim 或 scanner exemption。

## 9. 开工顺序

先补 core index named export，再改外国 Domain specifier 与 Gate topology。未全绿前不得把 GOAL 写成 R-F accepted 或 M2。

本 WO 已于 2026-08-27 完成实现与本切片验收。外国 production 零 `admin/core/domain/` specifier。item-06 两次 `15 files / 270 tests`，Gate topology `3/3`，`ARCHITECTURE_VALID`。不解冻 008 / 010 / 029，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
