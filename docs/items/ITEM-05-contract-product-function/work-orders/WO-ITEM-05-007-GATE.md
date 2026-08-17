# WO-ITEM-05-007-GATE Product Function prepare stage-boundary deadline

> 本页是 ACT-ITEM-05-007 的 **007-GATE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-073、已验收 007-RESUME / 007-TERM / 007-V / 007-O / 007-F。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-GATE` / `CTR-ITEM-05-073` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionPrepareGate`：与 007-RESUME 相同的 inspect/recover/接续，但每个未提交 stage 前一次 007-V；过期则 `FUNCTION_TIMEOUT` + 007-F + 007-O。**不覆盖** public facade、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-RESUME` / `007-TERM` / `007-V` / `007-O` / `007-F` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-007-BIND`](./WO-ITEM-05-007-BIND.md)。007 / 008 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` RESUME 控制序 + 007-V；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` RESUME inspect/recover/接续 | **closed** |
| `02` 007-V checkDeadline | **closed** |
| `03` 007-TERM fail | **closed** |
| `04` 007 整页 / FX-015 | **out of scope** |

## 1. 功能与目标

进程停在 `function_frozen`（或更后未 ready 的 prepared stage）后，只凭 Operation ref 恢复，并在每个未提交 stage 边界复验 deadline：

- 已提交 Function/Contract/input 不二次 freeze/write
- `active`：从未提交 stage 继续走到 `ready`
- `expired`：一次 007-F + 一次 007-O，返回 `FUNCTION_TIMEOUT`；inspect `failed`；后续 Port=0
- `ready`/`failed`/`cancelled` 只 inspect，不 check、不写
- 缺 fact / recover 对不上 / `operationTotalMs` 与 begin 不一致 → `RECONCILIATION_REQUIRED`，不 fail

### 1.1 非目标

public facade；改 RESUME/ORCH 已验收工厂键；007 整页；`callContext`；JS timer。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。007-V 转发已有 004-T；Clock 只由 Operation service 采样。不 import `session/application`。无 `Date`。

## 3. 架构位置与调用链

```text
gate({ operationRef, operationTotalMs, ...RESUME 剩余键 })
→ inspect
→ ready/failed/cancelled：只返回
→ recover 已提交 facts
→ 每个未提交 stage 前：checkDeadline
    expired → 007-F + 007-O → FUNCTION_TIMEOUT
    active → 接 ORCH 控制序
→ ready inspect
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-RESUME.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-GATE.md
packages/sdk/src/function/application/prepare-product-function-gate.ts
packages/sdk/test/item-05/prepare-product-function-gate.test.ts
```

禁止改 007 整页页首；禁止改已验收 RESUME/ORCH 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory 同 RESUME 七键。`operation` 必须带 `checkProductFunctionPreparationDeadline`。input = RESUME 十六键 + `operationTotalMs`。007-V 三键用 inspect 后的 live refs + 调用方 `operationTotalMs`。

## 5. Contract

### CTR-ITEM-05-073

**Surface：** `packages/sdk/src/function/application/prepare-product-function-gate.ts#createProductFunctionPrepareGate`。无 public export。

**输入 / 输出：** `{ operationRef, operationTotalMs }` + RESUME 剩余键 → ready inspect 或 mapped error。

**稳定错误：** 同 007-ORCH/TERM；过期固定 `FUNCTION_TIMEOUT`。

**Mock / 消费方：** 组合测试：`function_frozen` + 已过期 total → fail 且 function freeze=1；未过期 → ready。

**版本：** `1`。过期仍继续后继 stage 为 breaking。

## 6. 行为与边界

每输入结果唯一。已确定副作用不重放。N/A：Host secret。无 JS timer。

## 7. 验收

真实 Operation Store：begin+function freeze+stage 后调用 gate。

- `operationTotalMs` 与 begin 一致且仍 active → `ready`；function `freeze` commit=1
- begin 时 `operationTotalMs===1` 且 Clock 已越过 expires → `FUNCTION_TIMEOUT`；inspect `failed`；function freeze 仍为 1；contract freeze=0
- `ready` 上再 gate 零写
- extra-key：`FUNCTION_NOT_EXECUTABLE`，check=0，写=0

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-gate.test.ts packages/sdk/test/item-05/prepare-product-function-resume.test.ts packages/sdk/test/item-05/prepare-product-function.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

缺 fact / recover 对不上 / total 与 begin 不一致 → `RECONCILIATION_REQUIRED`，不重建 latest。过期走 TERM，不自动重放。

## 9. 开工顺序

页首已 `ready / ready`。007 整页保持 `incomplete/blocked`。
