# WO-ITEM-25-013 Headless Module-local Core 收口

> R-F 第八刀：把已验收 Headless Domain 收入 module-local core。不建空 application/ports/adapter，不开放 public facade，不解冻 001 / 005 整页与 002～012 父页，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-25` / `ACT-ITEM-25-013` / `CTR-ITEM-25-020` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F Headless module-core closure` |
| 直接前置 | `WO-ITEM-31-007` 已完成当前切片；ITEM-25 已装配 Domain 切片均 `done`（001 / 005 整页、002～012 仍 blocked） |
| 后继 | Scenario-pack；不得解释为 R-F Gate 已通过或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：内部可组装、行为等价；无 public Headless facade |

## 1. 功能与目标

Headless 已有 Domain 生产代码（missed-run / DST policy 分类器），但仍平铺在 `headless/domain`。R-F 已收口 Character、Observability、Artifact、Delivery、MCP、Subagent 与 UI-control。本刀按真实依赖收 Headless。无现成 application/ports 文件，不创建空壳。

完成后：

```text
packages/sdk/src/headless/
└── core/{domain,index.ts}
```

core 只保留既有 Domain。无 Admin/Host 边，不创建空 application/adapters/public/testing/ports。无旧路径 shim。

非目标：解冻 001 / 005 整页、002～012、cron/tzdb/TickId/scheduler、public Headless、R-F 全仓 SCC/RC/smoke Gate、M2。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-25/p0` 全绿。本刀只改内部路径与 topology；fixture expected、错误码、字面闭集不变。历史 accepted WO 保留历史路径；current contract/Item/GOAL 使用 `headless/core/...`。

## 3. 架构位置与调用链

```text
Headless core domain
          ↑
     core/index.ts
          ↑
     item-25 tests
```

- core 只依赖 Kernel 与同模块 core；禁止 Host、Storage 实现、Admin、adapters、composition、public。
- 旧 flat `domain` 删除，不留 shim。
- 不创建空 application/ports/adapter 目录。

## 4. 技术逻辑

允许：`packages/sdk/src/headless/**`、`packages/sdk/test/item-25/**`、ITEM-25 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、其他 Item 产品代码、M2 WO、历史 accepted WO 正文。测试只更新真实路径、owner/topology expectation 并新增 topology case；不得删行为断言或降低 case 数。

## 5. Contract

### CTR-ITEM-25-020

- **Surface：** `headless/core/index.ts` 为模块间 internal surface，不是 package public。既有 Domain 文件改挂 `core/domain/` 下同名路径。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-25/p0 继续直接 import core 文件；无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

## 6. 行为与边界

沿用当前 Behavior。目录移动不得改变 missed-run / DST policy 分类结果。N/A：cron、tzdb、TickId、persist、facade、Host I/O、并发新语义。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-25/p0 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-25/p0/headless-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-25/p0 跑两次，case 数不得减少。topology 证明：无 flat leftover；无空 application/ports；core 零 `kernel/admin`、Host、adapters；无 shim；index 无 `export *`。

## 8. 失败与恢复

失败回滚整刀路径切片，不加 shim 或 scanner exemption。

## 9. 开工顺序

先建 core 并 git-mv Domain，再修测试 specifier，写 core index 与 topology，同步 current contract 与 GOAL 前沿。未全绿前不得把 GOAL 写成 R-F Gate/M2 已通过。

本 WO 已于 2026-08-27 完成实现与本切片验收。Headless 形成 `core/{domain,index.ts}`；无 application/ports/adapter 空壳、无旧路径 shim。core 只依赖同模块 core（本刀 Domain 无 Kernel import）。topology `3/3`，item-25/p0 两次 `4 files / 26 tests`，`ARCHITECTURE_VALID`。不解冻 001 / 005 整页与 002～012 父页，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
