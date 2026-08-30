# WO-ITEM-08-014 Agent Module-local Core 收口

> R-C 第四刀：把已验收 Agent 生产能力收入 module-local core，把 Policy/Host/Admin 耦合文件留在 adapter，Domain/Application ExactRef 改走 Kernel decoder/encoder。不创建 `WO-ITEM-08-013`，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-014` / `CTR-ITEM-08-035` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-C Agent module-core closure` |
| 直接前置 | `WO-ITEM-14-012` 已完成当前切片；ITEM-08 已装配切片均 `done`（006 leftover unique 与 lifecycle `ACT-013` 仍 blocked） |
| 后继 | 其余仍直接依赖 `kernel/admin`、Host/Storage DTO 或 foreign implementation 的模块；不得解释为 R-D/R-F、lifecycle producer 或 M2 |
| 迁移分类 | `直接迁移 + 适配复用`；vendor copy=`0` |
| 风险等级 | `A`：module boundary、ExactRef、Admin/public consumer |
| 完成等级 | `功能可用`：内部可组装、行为等价；不激活 public Agent facade |
| Implementation review | `ACCEPT 0/0/2`（fresh scoped A 级；两项 P2 为 topology oracle 与历史测试数字精度，不阻塞接受） |

## 1. 功能与目标

Agent 已有 Domain/Application/Port，但生产文件仍平铺在 `domain/application/ports`，ExactRef 仍经 Admin helper；`file-port-input` 值导入 Policy core，`freeze-capabilities` 消费 Admin freeze-service，`start-agent` / `resolve-start-input` 类型导入 Session public。

完成后：

```text
packages/sdk/src/agent/
├── core/{domain,application,ports,index.ts}
└── adapters/{file-port-input,freeze-capabilities,resolve-start-input}.ts
```

core 只保留 Domain、不含 Admin/Host/Policy/public 的 Application 与 Port。Policy fingerprint parser、Admin freeze-service 与 Session-public start resolver 归 adapters。ExactRef object/byte 走 Kernel `decodeExactRefV1` / `encodeCanonicalExactRefV1`。无旧路径 shim。不得创建 `WO-ITEM-08-013`。

非目标：解冻 006 leftover unique / ACT-013 lifecycle producer、public Agent、Host execute、M2、搬 `kernel/admin`。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-07`、`item-08/p0`、`item-10`、`item-11/p0` 与 `item-13/p0/file-read.test.ts` 全绿。本刀只改内部路径与 ExactRef owner。`start-agent` 是 Run codec hub，必须留在 core。`start-agent` 源码不得匹配 `resolve-start-input`。

## 3. 架构位置与调用链

```text
Agent core domain ← core application → core ports
          ↑
     core/index.ts
          ↑
 adapters / Host / Tool builtin / tests
```

- core 只依赖 Kernel 与同模块 core；禁止 `kernel/admin`、Host、adapters、`session/public`、`policy/core`。
- adapters 依赖 core，并允许 Policy core / Session public / Admin freeze-service types。
- 旧 flat `domain/application/ports` 删除。

## 4. 技术逻辑

允许：`packages/sdk/src/agent/**`、`packages/sdk/src/testing/**`、`packages/sdk/src/host/**`、`packages/sdk/src/tool/adapters/builtin/**`、`packages/sdk/src/composition/strategy-resolution-port.ts`、`packages/sdk/test/item-{07,08,10,11,13}/**`、ITEM-08 docs、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、其他 Item 产品代码、M2 WO、`WO-ITEM-08-013`。

`start-agent` 去掉 `session/public` 类型，改为 duck-type `session.get` + `ownData(snapshot,"state")==="active"`。throwing Kernel wrapper 必须保持既有 try/catch fail map；错误码字段与 Admin `ADMIN_INPUT_INVALID` 对齐。

## 5. Contract

### CTR-ITEM-08-035

- **Surface：** `agent/core/index.ts` 为模块间 internal surface，不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。
- **稳定错误：** malformed ref 仍映射既有 Agent 错误，不泄漏 Admin ExactRef helper。
- **Mock / 消费方：** Host/Tool builtin/testing 换向 core 或 adapters；无 shim。
- **版本：** topology revision `1`。

## 6. 行为与边界

沿用当前 Behavior。目录移动不得改变 start/continue/control/HITL/file parser 结果。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-07 \
  packages/sdk/test/item-08/p0 \
  packages/sdk/test/item-10 \
  packages/sdk/test/item-11/p0 \
  packages/sdk/test/item-13/p0/file-read.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-08/p0/agent-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
```

相关 suite 跑两次，case 数不得减少。topology 证明：无 flat leftover；core 零 `kernel/admin`；core 不依赖 adapters/Host/`session/public`/`policy/core`；ExactRef 用 Kernel decoder；无 shim。

## 8. 失败与恢复

失败回滚整刀路径切片，不加 shim 或 scanner exemption。

## 9. 开工顺序

先建 core 与 ExactRef wrapper，再移 Policy/Admin/public 耦合文件到 adapters，换向 ExactRef，同步测试，补 topology。未全绿前不得把 GOAL 写成 R-D/R-F/M2 已通过。

本 WO 已于 2026-08-31 完成 fresh scoped A 级终审并 `ready / done / accepted`，review=`ACCEPT 0/0/2`。core 含 Domain、Application 与不含 Admin/Policy/public 的 Port；`file-port-input` / `freeze-capabilities` / `resolve-start-input` 归 adapters；ExactRef 走 Kernel decoder。当前 scoped suite 两轮均为 `107 files / 1284 tests`、Type Errors `0`，module topology `3/3`、Kernel ExactRef `9/9`、API Report `18/18`、`ARCHITECTURE_VALID`。2026-08-26 的 `128 files / 1586 tests` 是包含同一 multi-module checkpoint 其他切片的聚合记录，不作为本 WO scoped 命令数字。不创建 `WO-ITEM-08-013`，不解冻 lifecycle producer，不进入 M2。
