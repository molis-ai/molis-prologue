# WO-ITEM-24-014 Observability Module-local Core 收口

> R-F 第二刀：把已验收 Observability Domain/Application/Port 收入 module-local core，Memory sink 留在 adapters。不解冻 001-B/002-B/004-B/006/007/009 整页/010-B～013，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-24` / `ACT-ITEM-24-014` / `CTR-ITEM-24-021` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F Observability module-core closure` |
| 直接前置 | `WO-ITEM-18-013` 已完成当前切片；ITEM-24 已装配切片均 `done`（001-B/002-B/004-B/006/007/009 整页/010-B～013 仍 blocked） |
| 后继 | Artifact/Delivery/MCP/Subagent/UI-control/Headless/Scenario-pack；不得解释为 R-F Gate 已通过或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：内部可组装、行为等价；无 public Observability facade |

## 1. 功能与目标

Observability 已有 Domain/Application/Port 与 Memory adapters，但仍平铺在 `observability/{domain,application,ports}`。R-F 要求未声明例外的 flat production path 为 0。本刀只改内部路径。

完成后：

```text
packages/sdk/src/observability/
├── core/{domain,application,ports,index.ts}
└── adapters/{memory-audit-sink,memory-telemetry-sink,memory-observability-module}.ts
```

core 只保留 Domain、projection/redaction/catalog 与 Port。Memory sink 与装配根归 adapters。core 不依赖 adapters/Host/Admin。无旧路径 shim。

非目标：解冻 001-B/002-B/004-B/006/007/009 整页/010-B～013、Host journal、public Observability、R-F 全仓 SCC/RC/smoke Gate、M2。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-24` 全绿。本刀只改内部路径与 topology；fixture expected、错误码、sink 行为不变。历史 accepted WO 保留历史路径；current contract/Item/GOAL 使用 `observability/core/...`。

## 3. 架构位置与调用链

```text
Observability core domain ← core application → core ports
          ↑
     core/index.ts
          ↑
 adapters / tests
```

- core 只依赖 Kernel 与同模块 core。
- adapters 依赖 core；实现 Memory sink 与装配根。
- 旧 flat `domain/application/ports` 删除，不留 shim。

## 4. 技术逻辑

允许：`packages/sdk/src/observability/**`、`packages/sdk/test/item-24/**`、ITEM-24 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、其他 Item 产品代码、M2 WO、历史 accepted WO 正文。测试只更新真实路径、owner/topology expectation 并新增 topology case；不得删行为断言或降低 case 数。

## 5. Contract

### CTR-ITEM-24-021

- **Surface：** `observability/core/index.ts` 为模块间 internal surface，不是 package public。既有 Domain/Application/Port 文件改挂 `core/` 下同名路径。
- **输入 / 输出：** 既有函数/类型/错误/sink 行为保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-24 继续直接 import core 文件或 adapters；无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters 为 breaking。

## 6. 行为与边界

沿用当前 Behavior。目录移动不得改变 projection/redaction/catalog/scan/sink 结果。N/A：Host journal、Eval/Card、并发新语义。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-24 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-24/observability-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-24 跑两次，case 数不得减少。topology 证明：无 flat leftover；core 零 `kernel/admin`、Host、adapters；adapters 仍存在；无 shim；index 无 `export *`。

## 8. 失败与恢复

失败回滚整刀路径切片，不加 shim 或 scanner exemption。

## 9. 开工顺序

先建 core 并 git-mv Domain/Application/Port，再修 Kernel 相对路径、adapter specifier 与测试 specifier，写 core index 与 topology。未全绿前不得把 GOAL 写成 R-F Gate/M2 已通过。

本 WO 已于 2026-08-27 完成实现与本切片验收。Observability 形成 `core/{domain,application,ports,index.ts}`；Memory sink 留 adapters。core 只依赖 Kernel 与同模块 core。topology `3/3`，item-24 两次 `14 files / 109 tests`，`ARCHITECTURE_VALID`。不解冻 001-B/002-B/004-B/006/007/009 整页/010-B～013，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
