# WO-ITEM-14-012 Tool Module-local Core 收口

> R-C 第三刀：把已验收 Tool 生产能力收入 module-local core，把 Admin/Memory/builtin 适配留在 adapter，Domain/Broker ExactRef 改走 Kernel decoder/encoder。不开放 Host execute，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-012` / `CTR-ITEM-14-032` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-C Tool module-core closure` |
| 直接前置 | `WO-ITEM-27-012` 已完成当前切片；ITEM-14 已装配切片均 `done`（008 leftover unique 仍 blocked） |
| 后继 | Agent R-C；不得解释为 R-D/R-F 或 M2 |
| 迁移分类 | `直接迁移 + 适配复用`；vendor copy=`0` |
| 风险等级 | `A`：module boundary、ExactRef、Admin consumer |
| 完成等级 | `功能可用`：内部可组装、行为等价；不激活 public Tool facade |

## 1. 功能与目标

Tool 已有 Domain/Application/builtin adapter，但生产文件仍平铺在 `domain/application/ports`，`admin-registration.ts` 在根上，ExactRef 仍经 Admin helper。

完成后：

```text
packages/sdk/src/tool/
├── core/{domain,application/tool-wave.ts,ports/tool-snapshot.ts,index.ts}
├── adapters/{admin-registration,tool-admin,tool-attachment-service,
│             freeze-model-tool-bundle,tool-registry,tool-catalog,
│             tool-broker}.ts
└── adapters/builtin/   # 保持
```

core 只保留 Domain、wave 调度与不含 Admin/Host 的 snapshot/catalog 类型。Admin kernel、attachment、freeze、registry/catalog/broker 归 adapters。ExactRef object/byte 走 Kernel `decodeExactRefV1` / `encodeCanonicalExactRefV1`。无旧路径 shim。

非目标：解冻 14-008 leftover unique / 009-B / 010 / 011、Host execute、public Tool、M2。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-14/p0` 全绿。本刀只改内部路径与 ExactRef owner。`tool-wave` 被 ITEM-08 测试消费，必须同步换向。

## 3. 架构位置与调用链

```text
Tool core domain ← core application/tool-wave
          ↑
     core/ports/tool-snapshot.ts
          ↑
     core/index.ts
          ↑
 adapters / builtin / tests
```

- core 只依赖 Kernel 与同模块 core；禁止 `kernel/admin`、Host、adapters、Function public。
- adapters 依赖 core 与 Admin/Host/Agent ports。
- 旧 flat `domain/application/ports` 与根 `admin-registration.ts` 删除。

## 4. 技术逻辑

允许：`packages/sdk/src/tool/**`、`packages/sdk/src/testing/mock-tool-runtime.ts`、`packages/sdk/test/item-14/**`、`packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts`、ITEM-14 docs、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、其他 Item 产品代码、M2 WO。

## 5. Contract

### CTR-ITEM-14-032

- **Surface：** `tool/core/index.ts` 为模块间 internal surface，不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。
- **稳定错误：** Domain/Broker malformed ref 仍映射既有 Tool 错误，不泄漏 Admin ExactRef helper。
- **Mock / 消费方：** builtin 仍 duck-type Agent ports；mock-tool-runtime 路径可不变（仍 adapters/builtin）。
- **版本：** topology revision `1`。

## 6. 行为与边界

沿用当前 Behavior。目录移动不得改变 schedule/wave/prepare/builtin 结果。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-14/p0 \
  packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-14/p0/tool-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
```

item-14/p0 跑两次，case 数不得减少。topology 证明：无 flat leftover；core 零 `kernel/admin`；core 不依赖 adapters/Host；Domain ExactRef 用 Kernel decoder；无 shim。

## 8. 失败与恢复

失败回滚整刀路径切片，不加 shim 或 scanner exemption。

## 9. 开工顺序

先建 core 与 snapshot Port，再移 Admin 耦合文件到 adapters，换向 ExactRef，同步测试，补 topology。未全绿前不得把 GOAL 写成 Agent/R-F/M2 已通过。

本 WO 已于 2026-08-26 完成实现与本切片验收。core 含 Domain、wave 调度与 snapshot/catalog 类型 Port；Admin/attachment/freeze/registry/catalog/broker 归 adapters；builtin 仍在 adapters/builtin。Domain/Broker/freeze ExactRef 走 Kernel decoder。topology `3/3`，item-14/p0 两次 `18 files / 196 tests`，ITEM-08 scripted-turn 消费换向通过，`ARCHITECTURE_VALID`。不解冻 008 leftover unique / 009-B / 010 / 011，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
