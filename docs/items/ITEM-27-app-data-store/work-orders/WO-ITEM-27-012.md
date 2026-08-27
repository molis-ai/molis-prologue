# WO-ITEM-27-012 AppData Module-local Core 收口

> R-C 第二刀：把已验收 AppData 生产能力收入 module-local core，把 Admin/Memory 适配留在 adapter，Domain ExactRef 改走 Kernel decoder/encoder。不激活 `runtime.appData`，不实现 008 Host，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-27` / `ACT-ITEM-27-012` / `CTR-ITEM-27-018` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-C AppData module-core closure` |
| 直接前置 | `WO-ITEM-12-011` 已完成当前切片；ITEM-27 已装配切片均 `done/accepted`；architecture §3.1 |
| 后继 | Tool/Agent R-C；不得把本刀解释为 R-D/R-F 或 M2 |
| 迁移分类 | `直接迁移 + 适配复用`；vendor copy=`0` |
| 风险等级 | `A`：module boundary、ExactRef、Admin consumer；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：AppData 内部可组装、现有行为等价；`@prologue/sdk/app-data` 仍 unavailable |

## 1. 功能与目标

AppData 已有真实 Domain/Application/Port/Memory adapter，但生产文件仍平铺在 module root 的 `domain/application/ports`，`admin-registration.ts` 停在根上，Memory commit 在 application 与 adapters 双路径，Domain ExactRef 仍经 Admin helper。组装依赖目录知识，core 继续作为 `kernel/admin` consumer。

完成后：

```text
packages/sdk/src/app-data/
├── core/{domain,application,ports,index.ts}
├── adapters/{admin-registration,collection-registry-service,
│             memory-collection-reference-truth,memory-app-data-commit-port,
│             app-data-application-module,app-data-migration-service}.ts
```

core 只保留 Domain、不依赖 Admin 的 Application use case、以及 AppData-owned Port。Admin kernel、collection registry、Memory commit/reference-truth、module 装配根和 attachment migration 归 adapters。Domain ExactRef object/byte 走 `decodeExactRefV1` / `encodeCanonicalExactRefV1`。无旧路径 shim。

明确非目标：`WO-ITEM-27-008/009/010/011` 整页、public `@prologue/sdk/app-data`、Host `app-data@1`、M2 产品、搬 `kernel/admin`、AppData 新产品能力。

## 2. 必要背景与系统边界

冻结基线：当前 `packages/sdk/test/item-27` 行为 suite 全绿；`@prologue/sdk/app-data` unavailable。本刀只改变内部物理 owner 与 import topology，不改变 fixture expected、错误码、canonical bytes/digest 或 public capability truth。

`parseExactRef` 的 AppData issue-path 字段检查保留；canonical ExactRef 值/bytes 的 owner 是 Kernel core。`invalid` 映射既有 AppData Domain 错误。Admin `validateExactRef` 只留在 adapter。

## 3. 架构位置与调用链

```text
AppData core domain ← core application → core ports
          ↑
     core/index.ts
          ↑
 adapters / tests
```

- core 只依赖 Kernel 与同模块 core；禁止 `kernel/admin`、`app-data/adapters`、Host、Composition、Public、Function public。
- adapters 依赖 core 与 Admin/Function public；实现 Port 与装配根。
- 旧 `domain/application/ports` 与根 `admin-registration.ts` 删除，不留 shim。

## 4. 技术逻辑

允许：

```text
packages/sdk/src/app-data/**
packages/sdk/test/item-27/**
docs/items/ITEM-27-app-data-store/{README,plan,contract,behavior}.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-012.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止修改 fixture expected/value、package manifest、public entrypoint、API Report baseline、Host Rust/command/ACL、其他 Item、M2 WO。测试只允许更新真实路径、owner/topology expectation 并新增 module-core case；不得删行为断言或降低 case 数。

## 5. Contract

### CTR-ITEM-27-018

- **Surface：** source-internal `app-data/core/index.ts`。不是 package public export；`@prologue/sdk/app-data` 仍 unavailable。
- **输入 / 输出：** 既有函数、类型、error、ref/envelope/receipt shape 与调用次数保持原值；只改变 import specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。rule-set/collection/record 既有 AppData 与 Admin adapter 错误保持。Domain malformed ref 仍走既有 issue-path/SHAPE 映射。
- **Mock / 消费方：** Memory commit 仍 `hostAdapter="unavailable"`。测试与 adapter 消费 core index 或明确 adapter seam。无真实 Host app-data consumer。
- **版本：** topology revision `1`。新增 public export、core 再 import `kernel/admin` 或 adapters、恢复旧路径 shim 均须 Contract review。

## 6. 行为与边界

正常、失败、恢复、并发与安全结果沿用 Item 当前 Behavior。目录移动不得跳过 validator、CAS、fence 或 getLive。非法输入仍在原触点以原错误失败。不写新持久状态。

## 7. 验收

必须通过：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-27 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-27/app-data-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
```

item-27 suite 跑两次，case 数不得减少。topology 必须扫描真实 AppData source，证明：flat `domain/application/ports` 与根 `admin-registration.ts` 不存在；core 零 `kernel/admin`；core 不依赖 adapters/testing/public/composition/Function public；Domain ExactRef 使用 Kernel decoder/encoder；无旧路径 shim；AppData production graph 无 core↔adapter 反向边。

Definition of Done：topology 全绿；item-27 两次全绿；architecture verify 无新 exemption；diff 不含 M2、不含 `kernel/admin` 搬家。

## 8. 失败与恢复

失败时回滚整个路径切片，不保留一半新一半旧路径，不以 shim、scanner exemption 或弱化测试恢复绿色。若必须改变 public/Port shape、canonical bytes 或安全语义，停止并进入 Contract review。

## 9. 开工顺序

先移动 core 并建立精选 `core/index.ts`，再移动 adapters，同步全部测试路径，换向 Domain ExactRef，补 topology。测试未全绿前不得把 GOAL/roadmap 写成 Tool/R-F/M2 已通过。

本 WO 已于 2026-08-26 完成实现与本切片验收。core 含 Domain、collection-query/errors 与 record-store codec Port；Admin/Memory/module 装配根与 Function-public schema 校验服务归 adapters。Domain ExactRef 走 Kernel decoder/encoder，core 零 `kernel/admin`。topology `4/4`，item-27 两次 `32 files / 378 tests`，`ARCHITECTURE_VALID`。不闭合 Tool/Agent、R-F 或 M2，不解冻 `27-008/009`。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
