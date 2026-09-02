# WO-ITEM-04-030 Host 经 Session core index 消费 ResultResource Domain

> R-F 续刀：Host Tauri 不再 deep import `session/core/domain/*`。不解冻 011 / 012-A / 014-B / 015 / 016，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-030` / `CTR-ITEM-04-126` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F foreign Session Domain deep import = 0` |
| 直接前置 | `WO-ITEM-04-029`；`WO-ITEM-08-015` 已示范 Host 经 core index 消费 Domain |
| 后继 | 不得解释为 R-F accepted 或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：外国 production 零 `session/core/domain/` specifier；行为等价 |

## 1. 功能与目标

生产图只剩 `host/tauri/item04-result-resource.ts` deep import `session/core/domain/result-resource.js`。`session/core/index.ts` 已 named export 这些 validator/digest/type。本刀改 specifier。Port 深路径允许保留。不搬 `host/tauri` 文件。

完成后：`packages/sdk/src` 非 `session/` production 零 `session/core/domain/` specifier。无 shim。

非目标：迁 `host/tauri/item04-*`、改 Host Rust、public Session、解冻 011 / 012-A / 014-B / 015 / 016、M2。

## 2. 必要背景与系统边界

冻结基线：item-04 ResultResource Host/composition 套件全绿。本刀只改 specifier。ITEM-04 owner tests 可继续深路径。

## 3. 架构位置与调用链

```text
host/tauri/item04-result-resource.ts → session/core/index.ts → session/core/domain/result-resource.ts
host/tauri 仍可消费 session/core/ports
```

## 4. 技术逻辑

允许：`packages/sdk/src/host/tauri/item04-result-resource.ts`、`packages/sdk/test/governance/rf-gate-topology.test.ts`、ITEM-04 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止：改 Domain 算法、public export、Host Rust、M2 WO、`WO-ITEM-03-029`、`WO-ITEM-08-013`、历史 accepted WO 正文、scanner exemption。

## 5. Contract

### CTR-ITEM-04-126

- **Surface：** `session/core/index.ts` 投影 Host 已消费的 ResultResource Domain。不是 package public。
- **输入 / 输出：** 既有 manifest/retention validator 与 digest 保持；只改外国 specifier。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** Host Tauri ResultResource store；ITEM-04 owner tests 仍可深路径。
- **版本：** topology revision `1`。外国 production 恢复 `session/core/domain/` 为 breaking。

## 6. 行为与边界

沿用当前 Behavior。specifier 迁移不得改变 ResultResource stage/publish/read 结果。N/A：Directory/purge native ledger、public Session、并发新语义。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/item04-result-resource-store.test.ts \
  packages/sdk/test/item-04/result-resource-production-composition.test.ts \
  packages/sdk/test/governance/rf-gate-topology.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

相关 suite 跑两次。topology：外国 production 零 `session/core/domain/` specifier。

## 8. 失败与恢复

失败回滚本刀 specifier，不加 shim 或 scanner exemption。

## 9. 开工顺序

先改 Host specifier，再锁 Gate topology。未全绿前不得把 GOAL 写成 R-F accepted 或 M2。

本 WO 已于 2026-08-27 完成实现与本切片验收。外国 production 零 `session/core/domain/` specifier。ResultResource Host/composition 两次 `13/13`，Gate topology `6/6`，`ARCHITECTURE_VALID`。不解冻 011 / 012-A / 014-B / 015 / 016，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
