# WO-ITEM-16-012 Checkpoint Module-local Core 收口

> R-E 第二刀：把已验收 Checkpoint Domain/Application 收入 module-local core。不建空 ports/adapter、不开放 public facade、不解冻 002～011 父页，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-012` / `CTR-ITEM-16-044` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-E Checkpoint module-core closure` |
| 直接前置 | `WO-ITEM-09-013` 已完成当前切片；ITEM-16 已装配切片均 `done`（002～011 仍 blocked） |
| 后继 | Memory/Hook/Skill/Plugin；不得解释为 R-F 或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：内部可组装、行为等价；无 public Checkpoint facade |
| Implementation review | fresh scoped A级 `ACCEPT 0/0/0` |

## 1. 功能与目标

Checkpoint 已有 Domain/Application 生产代码，且只依赖 Kernel identity/Store/fingerprint，但仍平铺在 `checkpoint/{domain,application}`。TaskBoard 已有 core；本刀按真实依赖收 Checkpoint。无现成 ports 文件，不创建空 `ports/`。

完成后：

```text
packages/sdk/src/checkpoint/
└── core/{domain,application,index.ts}
```

core 只保留既有 Domain 与 persist/get application。无 Admin/Host 边，不创建空 adapters/public/testing/ports。ExactRef 继续是 Kernel typed `ExactRef`。Host Rust capture/inspect 不在本刀 allowlist。无旧路径 shim。

非目标：解冻 002～011、public Checkpoint、JS Host Port、16-003 durable blob、13-004、M2。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-16/p0` 全绿。本刀只改内部路径与 topology；fixture expected、错误码、CAS/fingerprint 不变。历史 accepted WO 保留历史路径；current contract/Item/GOAL 使用 `checkpoint/core/...`。

## 3. 架构位置与调用链

```text
Checkpoint core domain ← core application
          ↑
     core/index.ts
          ↑
     item-16 tests
```

- core 只依赖 Kernel 与同模块 core；禁止 Host、Storage 实现、Admin、adapters、composition、public。
- 旧 flat `domain/application` 删除，不留 shim。
- 不创建空 ports/adapter 目录。

## 4. 技术逻辑

允许：`packages/sdk/src/checkpoint/**`、`packages/sdk/test/item-16/**`、ITEM-16 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、其他 Item 产品代码、M2 WO、历史 accepted WO 正文。测试只更新真实路径、owner/topology expectation 并新增 topology case；不得删行为断言或降低 case 数。

## 5. Contract

### CTR-ITEM-16-044

- **Surface：** `checkpoint/core/index.ts` 为模块间 internal surface，不是 package public。既有 Domain/Application 文件改挂 `core/` 下同名路径。
- **输入 / 输出：** 既有函数/类型/错误/CAS/fingerprint 保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-16/p0 继续直接 import core 文件；无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 ports 壳为 breaking。

## 6. 行为与边界

沿用当前 Behavior。目录移动不得改变 persist/get/Domain 结果。N/A：Host capture 新产品、durable blob、并发新语义。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-16/p0 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-16/p0/checkpoint-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-16/p0 跑两次，case 数不得减少。topology 证明：无 flat leftover；无空 ports；core 零 `kernel/admin`、Host、adapters；无 shim；index 无 `export *`。

## 8. 失败与恢复

失败回滚整刀路径切片，不加 shim 或 scanner exemption。

## 9. 开工顺序

先建 core 并 git-mv Domain/Application，再修 Kernel 相对路径与测试 specifier，写 core index 与 topology，同步 current contract。未全绿前不得把 GOAL 写成 R-F/M2 已通过。

本 WO 已于 2026-08-31 完成 fresh scoped A级终审并`ready / done / accepted`，review=`ACCEPT 0/0/0`。Checkpoint 形成 `core/{domain,application,index.ts}`；无 ports/adapter 空壳、旧路径 shim、`export *`或foreign reverse import，core只依赖Kernel与同模块core。当前item-16/p0两轮`30 files / 324 tests`、topology `3/3`、Kernel focused `38/38`，typecheck、API baseline/patch compatibility与`ARCHITECTURE_VALID`全绿。历史`29 files / 317 tests`是本WO提交时准确数字，后续16-013增加`1 file / 7 tests`。不解冻002～011，不进入M2。
