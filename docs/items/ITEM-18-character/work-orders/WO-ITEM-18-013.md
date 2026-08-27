# WO-ITEM-18-013 Character Module-local Core 收口

> R-F 第一刀：把已验收 Character Domain/Application 收入 module-local core。不建空 ports/adapter，不开放 public facade，不解冻 001/002/004～012 父页，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-013` / `CTR-ITEM-18-044` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F Character module-core closure` |
| 直接前置 | R-E 已闭合（`WO-ITEM-22-011`）；ITEM-18 已装配切片均 `done`（001/002/004～012 仍 blocked） |
| 后继 | Observability/Artifact/Delivery/MCP/Subagent/UI-control/Headless/Scenario-pack；不得解释为 R-F Gate 已通过或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：内部可组装、行为等价；无 public Character facade |

## 1. 功能与目标

R-F 要求未声明例外的 flat production path 为 0。Character 已有 Domain/Application 生产代码，且只依赖 Kernel identity/Store/fingerprint/canonical-json，但仍平铺在 `character/{domain,application}`。本刀按真实依赖先收 Character。无现成 ports 文件，不创建空壳。

完成后：

```text
packages/sdk/src/character/
└── core/{domain,application,index.ts}
```

core 只保留既有 Domain 与 persist/get/list application。无 Admin/Host 边，不创建空 adapters/public/testing/ports。ExactRef 继续是 Kernel typed `ExactRef`。无旧路径 shim。

非目标：解冻 001/002/004～012 父页、public Character、R-F 全仓 SCC/RC/smoke Gate、M2。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-18/p0` 全绿。本刀只改内部路径与 topology；fixture expected、错误码、CAS/fingerprint 不变。历史 accepted WO 保留历史路径；current contract/Item/GOAL 使用 `character/core/...`。

## 3. 架构位置与调用链

```text
Character core domain ← core application
          ↑
     core/index.ts
          ↑
     item-18 tests
```

- core 只依赖 Kernel 与同模块 core；禁止 Host、Storage 实现、Admin、adapters、composition、public。
- 旧 flat `domain/application` 删除，不留 shim。
- 不创建空 ports/adapter 目录。

## 4. 技术逻辑

允许：`packages/sdk/src/character/**`、`packages/sdk/test/item-18/**`、ITEM-18 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、其他 Item 产品代码、M2 WO、历史 accepted WO 正文。测试只更新真实路径、owner/topology expectation 并新增 topology case；不得删行为断言或降低 case 数。

## 5. Contract

### CTR-ITEM-18-044

- **Surface：** `character/core/index.ts` 为模块间 internal surface，不是 package public。既有 Domain/Application 文件改挂 `core/` 下同名路径。
- **输入 / 输出：** 既有函数/类型/错误/CAS/fingerprint 保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-18/p0 继续直接 import core 文件；无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 ports 壳为 breaking。

## 6. 行为与边界

沿用当前 Behavior。目录移动不得改变 persist/get/list/delete/enable/disable/binding/Domain 结果。N/A：public facade、并发新语义。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-18/p0 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-18/p0/character-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-18/p0 跑两次，case 数不得减少。topology 证明：无 flat leftover；无空 ports；core 零 `kernel/admin`、Host、adapters；无 shim；index 无 `export *`。

## 8. 失败与恢复

失败回滚整刀路径切片，不加 shim 或 scanner exemption。

## 9. 开工顺序

先建 core 并 git-mv Domain/Application，再修 Kernel 相对路径与测试 specifier，写 core index 与 topology，同步 current contract。未全绿前不得把 GOAL 写成 R-F Gate/M2 已通过。

本 WO 已于 2026-08-27 完成实现与本切片验收。Character 形成 `core/{domain,application,index.ts}`；无 ports/adapter 空壳、无旧路径 shim。core 只依赖 Kernel 与同模块 core。topology `3/3`，item-18/p0 两次 `30 files / 260 tests`，`ARCHITECTURE_VALID`。不解冻 001/002/004～012 父页，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
