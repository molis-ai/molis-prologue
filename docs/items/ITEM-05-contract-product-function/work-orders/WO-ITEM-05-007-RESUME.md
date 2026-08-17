# WO-ITEM-05-007-RESUME Product Function prepare mid-stage resume

> 本页是 ACT-ITEM-05-007 的 **007-RESUME** 唯一开工入口。实现者只读本页、CTR-ITEM-05-072、已验收 007-ORCH / 007-TERM / 007-I / 007-J / 007-U / 007-P。这是一份可独立观察的恢复编排，不是单函数微 WO。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-RESUME` / `CTR-ITEM-05-072` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `resumeProductFunctionPrepare`：inspect 已有 facts，已提交 stage 只 `recover*`，从未提交 stage 继续 ORCH 控制序到 ready。**不覆盖** public facade、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-ORCH` / `007-TERM` / `007-I` / `007-J` / `007-U` / `007-P` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-007-GATE`](./WO-ITEM-05-007-GATE.md)。007 / 008 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` ORCH 控制序 + 已有 recover Ports；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` ORCH / TERM 编排与 fail | **closed** |
| `02` 007-I/J/U recover | **closed** |
| `03` 007-P inspect facts | **closed** |
| `04` 007 整页 / FX-015 | **out of scope** |

## 1. 功能与目标

进程在 `function_frozen`（或更后未 ready 的 prepared stage）退出后，只凭 Operation ref 恢复：

- 已提交 Function/Contract/input 不二次 freeze/write
- 从未提交 stage 继续走到 `ready`
- 重启后再 inspect 与第一次 ready 等价

### 1.1 非目标

public facade；改 ORCH 成功路径语义；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。inspect facts 是唯一进度源。不 import `session/application`。

## 3. 架构位置与调用链

```text
resume({ operationRef, ...同 ORCH 的剩余键 })
→ inspect
→ 按 facts prefix recover 已提交 receipt
→ 从下一 stage 接 ORCH 控制序
→ ready inspect
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-TERM.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-RESUME.md
packages/sdk/src/function/application/prepare-product-function-resume.ts
packages/sdk/test/item-05/prepare-product-function-resume.test.ts
```

已提交 stage 只调 recover；`ready`/`failed`/`cancelled` 只 inspect 不写。未知 / 缺 fact 走 007-TERM 映射（`RECONCILIATION_REQUIRED` 不 fail）。

## 5. Contract

### CTR-ITEM-05-072

**Surface：** `packages/sdk/src/function/application/prepare-product-function-resume.ts#createProductFunctionPrepareResume`。无 public export。

**输入 / 输出：** `{ operationRef }` + 与 ORCH 相同的剩余 prepare 键 → ready inspect 或 mapped error。

**稳定错误：** 同 007-ORCH/TERM。

**Mock / 消费方：** 组合测试：停在 `function_frozen` 后 resume，function freeze commit=1。

**版本：** `1`。对已提交 stage 再 freeze 为 breaking。

## 6. 行为与边界

每输入结果唯一。已确定副作用不重放。N/A：Host secret。

## 7. 验收

真实 Operation Store：begin+function freeze+stage 后调用 resume，得到 `ready`；function `freeze` commit 仍为 1；同 Store 重建 inspect 相等。`ready` 上 resume 零写。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-resume.test.ts packages/sdk/test/item-05/prepare-product-function.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

缺 fact / recover 对不上 → `RECONCILIATION_REQUIRED`，不重建 latest。

## 9. 开工顺序

页首已 `ready / ready`。007 整页保持 `incomplete/blocked`。
